// «تحميل الطاقم الثابت» over the draft of a day (docs/12-planning/atm-crew-board.md §24.2). Every id,
// code and name below is invented.
import { describe, expect, it } from 'vitest';
import {
  atmCrewPlanIssues,
  type AtmCrewLeftOffDto,
  type AtmCrewProjectedRowDto,
  type AtmCrewRowDto,
  type AtmCrewStandingDto,
  type AtmCrewVanDto,
} from '@ecms/contracts';
import {
  atmChangeCount,
  atmSentRows,
  discardAtmRow,
  patchAtmRow,
  placeAtm,
  rebaseAtmDraft,
  toAtmRows,
  vehiclelessAtmRow,
  type AtmPlanRow,
} from './atm-crew-plan';
import { laidBy, loadStandingIntoAtm, withoutStanding } from './atm-standing-load';

const V1 = 'v9100000000000000000a001'; // roster: a standing morning and evening crew
const V2 = 'v9100000000000000000a002'; // roster: a standing evening crew alone
const V3 = 'v9100000000000000000a003'; // off the roster: a standing «صباحي ومسائي» crew
const V4 = 'v9100000000000000000a004'; // roster: nothing standing
const L1 = 'e9100000000000000000a001';
const L2 = 'e9100000000000000000a002';
const L3 = 'e9100000000000000000a003';
const S1 = 'e9100000000000000000a011';

const van = (
  vehicleId: string,
  code: string,
  over: Partial<AtmCrewVanDto> = {},
): AtmCrewVanDto => ({
  vehicleId,
  vehicleCode: code,
  uncoded: null,
  onRoster: true,
  drivers: [],
  isAtmVan: true,
  main: null,
  evening: null,
  ...over,
});
const saved = (id: string, over: Partial<AtmCrewRowDto> = {}): AtmCrewRowDto => ({
  id,
  vehicleId: null,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  pairToken: null,
  createdAt: '2099-01-14T08:00:00.000Z',
  ...over,
});
const standingRow = (
  vehicleId: string,
  over: Partial<AtmCrewProjectedRowDto> = {},
): AtmCrewProjectedRowDto => ({
  vehicleId,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  ...over,
});
const answer = (over: Partial<AtmCrewStandingDto> = {}): AtmCrewStandingDto => ({
  date: '2099-01-15',
  ordinal: 'first',
  other: [],
  projection: {
    rows: [
      standingRow(V1, { leaderEmployeeId: L1, plannedTime: '07:00', rowColour: 'teal' }),
      standingRow(V1, { shift: 'evening', specialist1EmployeeId: S1 }),
      standingRow(V2, { shift: 'evening', leaderEmployeeId: L2 }),
      standingRow(V3, { shift: 'both', leaderEmployeeId: L3 }),
    ],
    leftOff: [],
  },
  vans: [van(V1, 'ATM-T91'), van(V2, 'ATM-T92'), van(V3, 'ATM-T93', { onRoster: false })],
  people: [],
  ...over,
});

/** A row the day refused whole. */
const refusedRow = (vehicleId: string): AtmCrewLeftOffDto => ({
  vehicleId,
  vehicleCode: 'ATM-T91',
  vanSlot: 'main',
  shift: 'morning',
  what: 'row',
  code: 'TAKEN',
  employeeId: null,
});

/** A day saved and emptied: the roster's vans, blank, and a saved row without a van. */
const day = (over: { vans?: AtmCrewVanDto[]; loose?: AtmCrewRowDto[] } = {}) =>
  toAtmRows({
    vans: over.vans ?? [van(V1, 'ATM-T91'), van(V2, 'ATM-T92'), van(V4, 'ATM-T94')],
    vehiclelessRows: over.loose ?? [saved('r9100000000000000000a009', { plannedTime: '09:00' })],
    projection: null,
  });
const of = (rows: readonly AtmPlanRow[], vehicleId: string): AtmPlanRow[] =>
  rows.filter((row) => row.vehicleId === vehicleId);
const words = (rows: readonly AtmPlanRow[]) =>
  rows.map((row) => [row.shift, row.slots.captain[0] ?? null, row.slots.specialist1[0] ?? null]);

describe('loadStandingIntoAtm — «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى»', () => {
  it('fills every van with nothing on it: its main row, its evening row, an evening row alone; an off-roster van joins', () => {
    const server = day();
    const load = loadStandingIntoAtm(server, server, answer(), 0);
    expect(words(of(load.rows, V1))).toEqual([
      ['morning', L1, null],
      ['evening', null, S1],
    ]);
    expect(of(load.rows, V1)[0]).toMatchObject({
      key: `van:${V1}`,
      plannedTime: '07:00',
      rowColour: 'teal',
      vehicleCode: 'ATM-T91',
    });
    expect(words(of(load.rows, V2))).toEqual([['evening', L2, null]]);
    expect(of(load.rows, V3)[0]).toMatchObject({ shift: 'both', onRoster: false, isAtmVan: true });
    expect(words(of(load.rows, V4))).toEqual([['morning', null, null]]);
    // Before the rows without a van.
    expect(load.rows.at(-1)?.vehicleId).toBeNull();
    expect(load).toMatchObject({
      filled: 3,
      kept: 0,
      same: 0,
      leftOff: [],
      seatedElsewhere: [],
    });
    expect(load.keys).toHaveLength(4);
    // What is sent is a plan the schema takes, each row a new one; four rows to save.
    const sent = atmSentRows(load.rows);
    expect(atmCrewPlanIssues(sent.rows)).toEqual([]);
    expect(sent.rows.filter((row) => row.vehicleId !== null)).toHaveLength(4);
    expect(atmChangeCount(load.rows, server)).toBe(4);
  });

  it('a van that holds anything keeps it — a crew, a time alone, a shift alone — and is counted', () => {
    const server = day();
    for (const fields of [{ plannedTime: '06:15' }, { rowColour: 'sky' as const }]) {
      const draft = patchAtmRow(server, `van:${V1}`, fields);
      const load = loadStandingIntoAtm(draft, server, answer(), 0);
      expect(of(load.rows, V1)).toEqual(of(draft, V1));
      expect(load).toMatchObject({ filled: 2, kept: 1, same: 0 });
    }
    const manned = placeAtm(server, `van:${V2}`, 'captain', L2);
    expect(loadStandingIntoAtm(manned, server, answer(), 0)).toMatchObject({ filled: 2, kept: 1 });
  });

  it('a person another row holds in that shift is left off, and said; his other shift is not a clash', () => {
    const server = day();
    const loose = 'loose:r9100000000000000000a009';
    // L1 works the morning on a row without a van; L2 too, whose standing crew is an evening one.
    const draft = placeAtm(placeAtm(server, loose, 'captain', L1), loose, 'specialist1', L2);
    const load = loadStandingIntoAtm(draft, server, answer(), 0);
    expect(words(of(load.rows, V1))).toEqual([
      ['morning', null, null],
      ['evening', null, S1],
    ]);
    expect(of(load.rows, V1)[0]?.plannedTime).toBe('07:00');
    expect(words(of(load.rows, V2))).toEqual([['evening', L2, null]]);
    expect(load.seatedElsewhere).toEqual([{ vehicleId: V1, shift: 'morning', employeeId: L1 }]);
    expect(load.leftOff).toEqual([]);
    expect(atmCrewPlanIssues(atmSentRows(load.rows).rows)).toEqual([]);
  });

  it('a row that would hold nothing once its person is left off is not filled', () => {
    const server = day();
    const only = answer({
      projection: { rows: [standingRow(V1, { leaderEmployeeId: L1 })], leftOff: [] },
      vans: [van(V1, 'ATM-T91')],
    });
    const draft = placeAtm(server, `van:${V4}`, 'captain', L1);
    const load = loadStandingIntoAtm(draft, server, only, 0);
    expect(load.rows).toBe(draft);
    expect(load).toMatchObject({ filled: 0, kept: 0, same: 0 });
    expect(load.seatedElsewhere).toHaveLength(1);
  });

  it('what the day refused is said for the vans it fills or refuses — not for a van left as it is', () => {
    const server = day();
    const entry = (vehicleId: string): AtmCrewLeftOffDto => ({
      vehicleId,
      vehicleCode: 'ATM-T9x',
      vanSlot: 'main',
      shift: 'morning',
      what: 'specialist2EmployeeId',
      code: 'ABSENT',
      employeeId: S1,
    });
    const said = answer();
    const refused = {
      ...said,
      projection: { rows: said.projection!.rows, leftOff: [entry(V1), entry(V2), entry(V4)] },
    };
    const draft = patchAtmRow(server, `van:${V2}`, { plannedTime: '18:00' });
    const load = loadStandingIntoAtm(draft, server, refused, 0);
    expect(load.leftOff.map((one) => one.vehicleId)).toEqual([V1, V4]);
  });

  it('a second load changes nothing: every van already holds its standing crew', () => {
    const server = day();
    const once = loadStandingIntoAtm(server, server, answer(), 0);
    const twice = loadStandingIntoAtm(once.rows, server, answer(), once.minted);
    expect(twice.rows).toBe(once.rows);
    expect(twice).toMatchObject({ filled: 0, kept: 0, same: 3, keys: [], minted: 0 });
    // What the first load said of them stands.
    expect([...twice.settled].sort()).toEqual([V1, V2, V3]);
  });

  it('on a day never saved, what the desk took off comes back as it was shown: nothing to save on it', () => {
    const { projection, vans } = answer();
    const shown = toAtmRows({ vans, vehiclelessRows: [], projection });
    // V1 emptied (its two rows), V3 — off the roster — binned.
    const draft = [`van:${V1}:evening`, `van:${V1}`, `van:${V3}`].reduce(
      (rows, key) => discardAtmRow(rows, key),
      shown as readonly AtmPlanRow[],
    );
    expect(atmChangeCount(draft, shown)).toBe(3);
    const load = loadStandingIntoAtm(draft, shown, answer(), 0);
    expect(load).toMatchObject({ filled: 2, same: 1, minted: 0 });
    expect(atmChangeCount(load.rows, shown)).toBe(0);
  });

  it('keeps the saved ids of the rows it fills: a saved van emptied here is updated, not made anew', () => {
    const server = day({
      vans: [
        van(V1, 'ATM-T91', {
          main: saved('r9100000000000000000a001', { vehicleId: V1, leaderEmployeeId: L3 }),
          evening: saved('r9100000000000000000a002', {
            vehicleId: V1,
            shift: 'evening',
            leaderEmployeeId: L2,
          }),
        }),
        van(V3, 'ATM-T93', {
          onRoster: false,
          main: saved('r9100000000000000000a003', { vehicleId: V3, leaderEmployeeId: S1 }),
        }),
      ],
    });
    const draft = [`van:${V1}:evening`, `van:${V1}`, `van:${V3}`].reduce(
      (rows, key) => discardAtmRow(rows, key),
      server as readonly AtmPlanRow[],
    );
    const load = loadStandingIntoAtm(draft, server, answer(), 4);
    expect(of(load.rows, V1).map((row) => row.crewId)).toEqual([
      'r9100000000000000000a001',
      'r9100000000000000000a002',
    ]);
    expect(of(load.rows, V3).map((row) => row.crewId)).toEqual(['r9100000000000000000a003']);
    const keys = load.rows.map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a van saved with one row and emptied here: one row keeps the saved id, the other is new', () => {
    for (const held of [
      { main: saved('r9100000000000000000a001', { vehicleId: V1, leaderEmployeeId: L3 }) },
      {
        evening: saved('r9100000000000000000a002', {
          vehicleId: V1,
          shift: 'evening' as const,
          leaderEmployeeId: L2,
        }),
      },
    ]) {
      const server = day({ vans: [van(V1, 'ATM-T91', held)] });
      const draft = discardAtmRow(server, server[0]!.key);
      const load = loadStandingIntoAtm(draft, server, answer(), 0);
      const ids = of(load.rows, V1).map((row) => row.crewId);
      expect(ids).toEqual([server[0]!.crewId, null]);
      expect(atmCrewPlanIssues(atmSentRows(load.rows).rows)).toEqual([]);
    }
  });

  it('two desks press it on one day: the second’s draft is the first’s save, nothing twice', () => {
    const server = day();
    const load = loadStandingIntoAtm(server, server, answer(), 0);
    // What the first desk's save answers: the same rows, each with its id, under the vans' own keys.
    const next = toAtmRows({
      vans: [
        van(V1, 'ATM-T91', {
          main: saved('n1', {
            vehicleId: V1,
            leaderEmployeeId: L1,
            plannedTime: '07:00',
            rowColour: 'teal',
          }),
          evening: saved('n2', { vehicleId: V1, shift: 'evening', specialist1EmployeeId: S1 }),
        }),
        van(V2, 'ATM-T92', {
          evening: saved('n3', { vehicleId: V2, shift: 'evening', leaderEmployeeId: L2 }),
        }),
        van(V4, 'ATM-T94'),
        van(V3, 'ATM-T93', {
          onRoster: false,
          main: saved('n4', { vehicleId: V3, shift: 'both', leaderEmployeeId: L3 }),
        }),
      ],
      vehiclelessRows: [saved('r9100000000000000000a009', { plannedTime: '09:00' })],
      projection: null,
    });
    const mine = rebaseAtmDraft(load.rows, server, next);
    expect(mine).toHaveLength(next.length);
    expect(atmChangeCount(mine, next)).toBe(0);
    expect(atmCrewPlanIssues(atmSentRows(mine).rows)).toEqual([]);
  });

  it('a van that holds its crew while the day refuses its standing row whole is left as it is, and nothing said of it', () => {
    const server = day();
    const draft = placeAtm(server, `van:${V1}`, 'captain', L3);
    const refused = answer({
      projection: {
        rows: [],
        leftOff: [
          {
            vehicleId: V1,
            vehicleCode: 'ATM-T91',
            vanSlot: 'main',
            shift: 'morning',
            what: 'row',
            code: 'IN_WORKSHOP',
            employeeId: null,
          },
        ],
      },
      vans: [],
    });
    expect(loadStandingIntoAtm(draft, server, refused, 0)).toMatchObject({ kept: 1, leftOff: [] });
    // Empty on this board, it is said.
    expect(loadStandingIntoAtm(server, server, refused, 0)).toMatchObject({ kept: 0, filled: 0 });
    expect(loadStandingIntoAtm(server, server, refused, 0).leftOff).toHaveLength(1);
  });

  it('mints fresh keys after the page’s own', () => {
    const server = day();
    const draft = [...server, vehiclelessAtmRow(7)];
    const load = loadStandingIntoAtm(draft, server, answer(), 7);
    expect(load.keys.filter((key) => key.startsWith('new:'))).toEqual(['new:8', 'new:9']);
    expect(load.minted).toBe(2);
  });

  it('nothing standing: the draft as it was', () => {
    const server = day();
    const none = answer({ projection: null, vans: [] });
    expect(loadStandingIntoAtm(server, server, none, 0)).toMatchObject({
      rows: server,
      filled: 0,
      kept: 0,
      same: 0,
      leftOff: [],
      seatedElsewhere: [],
    });
  });
});

// The owner, 2026-12-24: «فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد او اتنين» (§26).
describe('the second standing crew over the first', () => {
  const FIRST = answer().projection?.rows ?? [];
  /** V1 and V2 with other people; V3, off the roster, is the first crew's alone; V4 the second's. */
  const SECOND: AtmCrewProjectedRowDto[] = [
    standingRow(V1, { leaderEmployeeId: L2, plannedTime: '09:00' }),
    standingRow(V2, { leaderEmployeeId: L1 }),
    standingRow(V4, { shift: 'evening', specialist1EmployeeId: S1 }),
  ];
  const VANS = [
    van(V1, 'ATM-T91'),
    van(V2, 'ATM-T92'),
    van(V3, 'ATM-T93', { onRoster: false }),
    van(V4, 'ATM-T94'),
  ];
  const second = (over: Partial<AtmCrewStandingDto> = {}): AtmCrewStandingDto => ({
    date: '2099-01-15',
    ordinal: 'second',
    projection: { rows: SECOND, leftOff: [] },
    other: FIRST,
    vans: VANS,
    people: [],
    ...over,
  });
  const first = (): AtmCrewStandingDto => ({
    ...second(),
    ordinal: 'first',
    projection: { rows: FIRST, leftOff: [] },
    other: SECOND,
  });
  /** A day never saved: the first crew by itself on every van. */
  const unsaved = () =>
    toAtmRows({ vans: VANS, vehiclelessRows: [], projection: { rows: FIRST, leftOff: [] } });
  /** The first crew, saved as it was: each row under its own id. */
  const savedFirst = () => {
    const row = (id: string, at: number): AtmCrewRowDto =>
      saved(id, { ...FIRST[at], pairToken: null });
    return day({
      loose: [],
      vans: [
        van(V1, 'ATM-T91', { main: row('r-1', 0), evening: row('r-2', 1) }),
        van(V2, 'ATM-T92', { evening: row('r-3', 2) }),
        van(V3, 'ATM-T93', { onRoster: false, main: row('r-4', 3) }),
        van(V4, 'ATM-T94'),
      ],
    });
  };

  it('on a day never saved the whole day becomes the second: the first gives way on every van, and one it alone was on leaves', () => {
    const server = unsaved();
    const load = loadStandingIntoAtm(server, server, second(), 0);
    expect(load).toMatchObject({ filled: 3, cleared: 1, kept: 0, same: 0, seatedElsewhere: [] });
    expect(words(of(load.rows, V1))).toEqual([['morning', L2, null]]);
    expect(of(load.rows, V1)[0]).toMatchObject({ plannedTime: '09:00', rowColour: null });
    // A person of both crews is on their van of the second, not left off for the first's.
    expect(words(of(load.rows, V2))).toEqual([['morning', L1, null]]);
    expect(of(load.rows, V3)).toEqual([]);
    expect(words(of(load.rows, V4))).toEqual([['evening', null, S1]]);
    expect(atmCrewPlanIssues(atmSentRows(load.rows).rows)).toEqual([]);
    // And the first, loaded back, is the day as the server shows it: nothing to save.
    const back = loadStandingIntoAtm(load.rows, server, first(), load.minted);
    expect(back).toMatchObject({ filled: 3, cleared: 1, kept: 0 });
    expect(atmChangeCount(back.rows, server)).toBe(0);
  });

  it('on a day saved with the first the rows keep their saved ids; what the second does not take is deleted', () => {
    const server = savedFirst();
    const load = loadStandingIntoAtm(server, server, second(), 0);
    expect(load).toMatchObject({ filled: 3, cleared: 1, kept: 0 });
    const sent = atmSentRows(load.rows).rows;
    expect(sent.map((row) => [row.vehicleId, row.shift, row.id ?? null])).toEqual([
      [V1, 'morning', 'r-1'],
      [V2, 'morning', 'r-3'],
      [V4, 'evening', null],
    ]);
    // r-2 and r-4 are named by nothing: the save deletes them.
    expect(atmChangeCount(load.rows, server)).toBe(5);
  });

  it('a van a hand changed stays, whichever crew it came from, and is counted; its people are left off the others and said', () => {
    const server = unsaved();
    const draft = patchAtmRow(server, `van:${V1}`, { plannedTime: '07:15' });
    const load = loadStandingIntoAtm(draft, server, second(), 0);
    expect(load).toMatchObject({ filled: 1, kept: 1, cleared: 2 });
    expect(of(load.rows, V1).map((row) => row.plannedTime)).toEqual(['07:15', null]);
    // L1 leads V1 still, and S1 its evening row: neither is seated twice.
    expect(load.seatedElsewhere).toEqual([
      { vehicleId: V2, shift: 'morning', employeeId: L1 },
      { vehicleId: V4, shift: 'evening', employeeId: S1 },
    ]);
  });

  it('a van both crews man alike is neither emptied nor filled', () => {
    const server = unsaved();
    const alike = second({
      projection: {
        rows: [FIRST[2] as AtmCrewProjectedRowDto, SECOND[2] as AtmCrewProjectedRowDto],
        leftOff: [],
      },
    });
    const load = loadStandingIntoAtm(server, server, alike, 0);
    expect(load.same).toBe(1);
    expect(of(load.rows, V2)[0]).toBe(of(server, V2)[0]);
  });

  it('with nothing of the crew to lay, the other stays as it is: a day is never emptied by a load', () => {
    const server = unsaved();
    for (const none of [
      second({ projection: null, other: [], vans: [] }),
      // Set up, and refused whole by the day.
      second({ projection: { rows: [], leftOff: [refusedRow(V1)] } }),
    ]) {
      const load = loadStandingIntoAtm(server, server, none, 0);
      expect(load.rows).toBe(server);
      expect(load).toMatchObject({ filled: 0, cleared: 0 });
    }
  });

  it('a van whose row of the second the day refused is emptied of the first, and the refusal said', () => {
    const server = unsaved();
    const load = loadStandingIntoAtm(
      server,
      server,
      second({
        projection: { rows: [SECOND[1] as AtmCrewProjectedRowDto], leftOff: [refusedRow(V1)] },
      }),
      0,
    );
    expect(load).toMatchObject({ filled: 1, cleared: 2 });
    expect(words(of(load.rows, V1))).toEqual([['morning', null, null]]);
    expect(load.leftOff).toHaveLength(1);
  });

  // The review of §26, 2026-12-24.
  const crewA = (...rows: AtmCrewProjectedRowDto[]) => rows;
  /** A day never saved: the roster's vans, and those off it that these rows bring. */
  const day2 = (rows: AtmCrewProjectedRowDto[]) =>
    toAtmRows({
      vans: VANS.filter((one) => one.onRoster || rows.some((r) => r.vehicleId === one.vehicleId)),
      vehiclelessRows: [],
      projection: { rows, leftOff: [] },
    });
  const ask = (
    ordinal: 'first' | 'second',
    mine: AtmCrewProjectedRowDto[],
    other: AtmCrewProjectedRowDto[],
    over: Partial<AtmCrewStandingDto> = {},
  ): AtmCrewStandingDto => ({
    date: '2099-01-15',
    ordinal,
    projection: { rows: mine, leftOff: [] },
    other,
    vans: VANS,
    people: [],
    ...over,
  });
  const on1 = standingRow(V1, { leaderEmployeeId: L1 });
  const on2 = standingRow(V2, { leaderEmployeeId: L2 });
  const on4 = standingRow(V4, { leaderEmployeeId: L3 });

  it('a crew that is a part of the other is loaded too: the vans it leaves out are emptied, there and back', () => {
    const [full, part] = [crewA(on1, on2, on4), crewA(on1)];
    const server = day2(full);
    const load = loadStandingIntoAtm(server, server, ask('second', part, full), 0);
    expect(load).toMatchObject({ filled: 0, same: 1, cleared: 2, kept: 0 });
    expect(words(of(load.rows, V1))).toEqual([['morning', L1, null]]);
    expect(words(of(load.rows, V2))).toEqual([['morning', null, null]]);
    // The other way about: the first is the part.
    const small = day2(part);
    const more = loadStandingIntoAtm(small, small, ask('second', full, part), 0);
    const back = loadStandingIntoAtm(more.rows, small, ask('first', part, full), more.minted);
    expect(back).toMatchObject({ filled: 0, same: 1, cleared: 2 });
    expect(atmChangeCount(back.rows, small)).toBe(0);
  });

  it('a van a load itself filled short of somebody still gives way: no hand touched it', () => {
    const first1 = crewA(on1, standingRow(V2, { leaderEmployeeId: L2, plannedTime: '08:00' }));
    const second1 = crewA(
      standingRow(V1, { leaderEmployeeId: L2 }),
      standingRow(V2, { leaderEmployeeId: L1, specialist1EmployeeId: S1, plannedTime: '10:00' }),
    );
    const server = day2(first1);
    // A time changed by hand: V1 keeps L1, so V2 takes the second's crew without them.
    const draft = patchAtmRow(server, `van:${V1}`, { plannedTime: '07:15' });
    const load = loadStandingIntoAtm(draft, server, ask('second', second1, first1), 0);
    expect(words(of(load.rows, V2))).toEqual([['morning', null, S1]]);
    const back = loadStandingIntoAtm(
      load.rows,
      server,
      ask('first', first1, second1),
      load.minted,
      load.laid,
    );
    expect(back).toMatchObject({ filled: 1, kept: 1 });
    expect(of(back.rows, V2)[0]).toMatchObject({ plannedTime: '08:00' });
    // One of its people moved off it by a hand: what is left there is that hand's plan.
    const moved = placeAtm(load.rows, `van:${V4}`, 'specialist1', S1);
    const kept = loadStandingIntoAtm(moved, server, ask('first', first1, second1), 9, load.laid);
    expect(kept.keptVans).toEqual(new Set([V1, V2]));
  });

  it('what the day showed by itself gives way as it was shown, whatever changed since the page read it', () => {
    const server = day2(
      crewA(standingRow(V1, { leaderEmployeeId: L1, specialist1EmployeeId: S1 })),
    );
    // S1 is away by the time the button is pressed: the first is answered without them.
    const answered = ask('second', crewA(on2), crewA(on1));
    expect(loadStandingIntoAtm(server, server, answered, 0)).toMatchObject({ kept: 1, cleared: 0 });
    expect(loadStandingIntoAtm(server, server, answered, 0, laidBy('first', server))).toMatchObject(
      { kept: 0, cleared: 1, filled: 1 },
    );
  });

  it('a van a hand changed is counted though the crew loaded has nobody for it', () => {
    const [full, part] = [crewA(on1, on2), crewA(standingRow(V2, { leaderEmployeeId: L3 }))];
    const server = day2(full);
    const draft = patchAtmRow(server, `van:${V1}`, { plannedTime: '07:15' });
    const load = loadStandingIntoAtm(draft, server, ask('second', part, full), 0);
    expect(load).toMatchObject({ filled: 1, kept: 1, cleared: 0 });
    expect(load.settled).toEqual(new Set([V1]));
  });

  it('a van off the roster the other crew brought with nobody left on it goes with that crew', () => {
    const full = crewA(on1, standingRow(V3));
    const server = day2(full);
    expect(of(server, V3)).toHaveLength(1);
    const load = loadStandingIntoAtm(server, server, ask('second', crewA(on2), full), 0);
    expect(of(load.rows, V3)).toEqual([]);
    expect(load.cleared).toBe(1);
    // Back to the first: the day shows the van again, blank, as before any press.
    const back = loadStandingIntoAtm(
      load.rows,
      server,
      ask('first', full, crewA(on2)),
      9,
      load.laid,
    );
    expect(back.rows.map(({ key }) => key).sort()).toEqual(server.map(({ key }) => key).sort());
    expect(of(back.rows, V3)).toEqual(of(server, V3));
    // The same where the second put its own people on that van meanwhile.
    const on3 = crewA(on2, standingRow(V3, { leaderEmployeeId: L3 }));
    const over = loadStandingIntoAtm(server, server, ask('second', on3, full), 0);
    expect(words(of(over.rows, V3))).toEqual([['morning', L3, null]]);
    const again = loadStandingIntoAtm(over.rows, server, ask('first', full, on3), 9, over.laid);
    expect(of(again.rows, V3)).toEqual(of(server, V3));
    // And one a hand added there is that hand's: it does not go with the crew.
    const brought = server.map((row) => (row.vehicleId === V3 ? { ...row, key: 'new:4' } : row));
    const kept = loadStandingIntoAtm(brought, server, ask('second', crewA(on2), full), 9);
    expect(of(kept.rows, V3)).toHaveLength(1);
  });

  it('what the day refused on a van both crews man alike is told apart: true of it, and no news', () => {
    const server = day2(crewA(on1, on2));
    const away = {
      ...refusedRow(V1),
      what: 'specialist1EmployeeId',
      code: 'ABSENT',
      employeeId: S1,
    };
    const load = loadStandingIntoAtm(
      server,
      server,
      ask('second', crewA(on1, on4), crewA(on1, on2), {
        projection: { rows: [on1, on4], leftOff: [away as AtmCrewLeftOffDto] },
      }),
      0,
    );
    expect(load.leftOff).toEqual([]);
    expect(load.leftOffSame).toEqual([away]);
  });

  it('the first crew changed on its page meanwhile is nothing to a draft that holds the second', () => {
    const full = crewA(on1, on2);
    const server = day2(full);
    const load = loadStandingIntoAtm(
      server,
      server,
      ask('second', crewA(standingRow(V1, { leaderEmployeeId: L3 })), full),
      0,
    );
    // Its page gains an evening row on V1 and a crew on V4.
    const next = day2(
      crewA(on1, standingRow(V1, { shift: 'evening', leaderEmployeeId: L2 }), on2, on4),
    );
    const rebased = rebaseAtmDraft(load.rows, withoutStanding(server), withoutStanding(next));
    expect(words(rebased)).toEqual([
      ['morning', L3, null],
      ['morning', null, null],
      ['morning', null, null],
    ]);
    expect(rebased.map((row) => row.vehicleId)).toEqual([V1, V2, V4]);
  });
});
