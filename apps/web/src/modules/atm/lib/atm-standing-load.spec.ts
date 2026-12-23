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
import { loadStandingIntoAtm } from './atm-standing-load';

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
