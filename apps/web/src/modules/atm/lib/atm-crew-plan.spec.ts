// «لوحة تشغيلة الصراف الآلي» — the row model (docs/12-planning/atm-crew-board.md §10.7, §12.7): every
// function of the table, pinned. Every id, code, plate and name below is invented.
import { describe, expect, it } from 'vitest';
import {
  ErrorCodes,
  type AtmCrewBoardDto,
  type AtmCrewPersonDto,
  type AtmCrewRowDto,
  type AtmCrewVanDto,
  type OperationsCrewMemberDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { translate } from '../../../platform/localization/i18n';
import { PLAN_POOLS, crewRoleOf, listPool, planPoolOf } from '../../operations/lib/crew-plan';
import {
  ATM_SWAP_MODEL,
  addEvening,
  atmChangeCount,
  atmCrewMember,
  atmLooseNumber,
  atmPlanRefusal,
  atmPoolListing,
  atmReleaseVan,
  atmRowShortfall,
  atmSeatsOf,
  atmShortWords,
  atmVanChoices,
  atmWrongSlotOf,
  canAddEvening,
  citRoleOf,
  discardAtmRow,
  freeAtm,
  giveAtmVan,
  isShiftRefusal,
  orderAtmRows,
  placeAtm,
  rebaseAtmDraft,
  setShift,
  toAtmPlan,
  toAtmRows,
  vehiclelessAtmRow,
  type AtmPlanRow,
} from './atm-crew-plan';

const BRANCH = 'b9000000000000000000a001';
const LINKED = 'b9000000000000000000a002';
const V1 = 'v9000000000000000000a001'; // roster, nothing saved
const V2 = 'v9000000000000000000a002'; // roster, saved «صباحي ومسائي»
const V3 = 'v9000000000000000000a003'; // off the roster, only its evening row saved
const V4 = 'v9000000000000000000a004'; // free
const V5 = 'v9000000000000000000a005'; // free, in the workshop
const V6 = 'v9000000000000000000a006'; // roster, its main and evening rows saved
const L1 = 'e9000000000000000000a001';
const L2 = 'e9000000000000000000a002';
const S1 = 'e9000000000000000000a011';
const S2 = 'e9000000000000000000a012';
const S3 = 'e9000000000000000000a013';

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
  createdAt: '2026-12-01T08:00:00.000Z',
  ...over,
});

const van = (
  vehicleId: string,
  code: string,
  over: Partial<AtmCrewVanDto> = {},
): AtmCrewVanDto => ({
  vehicleId,
  vehicleCode: code,
  uncoded: null,
  onRoster: true,
  drivers: [{ employeeId: 'd9000000000000000000a001', fullNameAr: 'سائق تجريبي' }],
  isAtmVan: true,
  main: null,
  evening: null,
  ...over,
});

const person = (employeeId: string, over: Partial<AtmCrewPersonDto> = {}): AtmCrewPersonDto => ({
  employeeId,
  code: employeeId.slice(-4),
  fullNameAr: `موظف تجريبي ${employeeId.slice(-2)}`,
  status: 'active',
  jobTitle: null,
  phone: null,
  branchId: BRANCH,
  role: 'specialist',
  roleRecorded: true,
  inCrew: true,
  availability: null,
  ...over,
});

const board = (over: Partial<AtmCrewBoardDto> = {}): AtmCrewBoardDto => ({
  date: '2099-01-15',
  today: '2099-01-14T00:00:00.000Z',
  past: false,
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' } },
  canPlan: true,
  version: 4,
  filedAs: [BRANCH, LINKED],
  vans: [
    van(V1, 'ATM-T01'),
    van(V2, 'ATM-T02', {
      main: saved('r9000000000000000000a002', {
        vehicleId: V2,
        shift: 'both',
        leaderEmployeeId: L1,
        specialist1EmployeeId: S1,
      }),
    }),
    van(V6, 'ATM-T06', {
      main: saved('r9000000000000000000a006', { vehicleId: V6, leaderEmployeeId: L2 }),
      evening: saved('r9000000000000000000a016', {
        vehicleId: V6,
        shift: 'evening',
        specialist1EmployeeId: S2,
      }),
    }),
    van(V3, 'ATM-T03', {
      onRoster: false,
      drivers: [],
      evening: saved('r9000000000000000000a003', { vehicleId: V3, shift: 'evening' }),
    }),
  ],
  vehiclelessRows: [saved('r9000000000000000000a009', { specialist1EmployeeId: S3 })],
  freeVans: [
    { vehicleId: V4, vehicleCode: 'ATM-T04', uncoded: null, inWorkshop: false },
    { vehicleId: V5, vehicleCode: 'ATM-T05', uncoded: null, inWorkshop: true },
  ],
  workshopVehicleIds: [V5],
  unidentifiedVehicles: 0,
  people: [
    person(L1, { role: 'leader' }),
    person(L2, { role: 'leader' }),
    person(S1),
    person(S2),
    person(S3),
  ],
  peopleSource: 'configured',
  sectors: [],
  directions: [],
  shiftTypes: [],
  ...over,
});

const rowOf = (rows: readonly AtmPlanRow[], key: string): AtmPlanRow => {
  const row = rows.find((candidate) => candidate.key === key);
  if (row === undefined) throw new Error(`no row ${key}`);
  return row;
};

describe('toAtmRows / orderAtmRows — keys and the drawn order (DA-3)', () => {
  it('draws every van as its main row, then its evening row; the rows without a van last', () => {
    const rows = toAtmRows(board());
    expect(rows.map((row) => row.key)).toEqual([
      `van:${V1}`,
      `van:${V2}`,
      `van:${V6}`,
      `van:${V6}:evening`,
      `van:${V3}`,
      `van:${V3}:evening`,
      'loose:r9000000000000000000a009',
    ]);
    expect(rowOf(rows, `van:${V1}`)).toMatchObject({ shift: 'morning', crewId: null, notes: null });
    expect(rowOf(rows, `van:${V2}`)).toMatchObject({
      shift: 'both',
      crewId: 'r9000000000000000000a002',
      slots: { captain: [L1], specialist1: [S1], specialist2: [] },
    });
  });

  it('an off-roster van whose only saved row is its evening row draws a blank «صباحي» row above it', () => {
    const rows = toAtmRows(board());
    expect(rowOf(rows, `van:${V3}`)).toMatchObject({
      shift: 'morning',
      crewId: null,
      onRoster: false,
      vehicleId: V3,
    });
    const keys = rows.map((row) => row.key);
    expect(keys.indexOf(`van:${V3}:evening`)).toBe(keys.indexOf(`van:${V3}`) + 1);
  });

  it('puts an evening row added on screen directly under its main row', () => {
    const rows = toAtmRows(board());
    const shuffled = [
      ...rows.slice(1),
      { ...vehiclelessAtmRow(7), vehicleId: V1, shift: 'evening' as const },
      rows[0] as AtmPlanRow,
    ];
    const ordered = orderAtmRows(shuffled).map((row) => row.key);
    expect(ordered.indexOf('new:7')).toBe(ordered.indexOf(`van:${V1}`) + 1);
  });

  it('no answer yet → no rows', () => {
    expect(toAtmRows(undefined)).toEqual([]);
  });
});

describe('placeAtm / freeAtm — DA-4, one a slot (B1, DA-5)', () => {
  const rows = toAtmRows(board());

  it('a chip dragged from a seat MOVES: it leaves that seat', () => {
    const next = placeAtm(rows, `van:${V1}`, 'captain', L1, { key: `van:${V2}`, slot: 'captain' });
    expect(rowOf(next, `van:${V1}`).slots.captain).toEqual([L1]);
    expect(rowOf(next, `van:${V2}`).slots.captain).toEqual([]);
  });

  it('a chip from a pool is placed, and leaves only a seat that clashes with the target’s shift', () => {
    // S2 sits on V6's evening row; placed on V1's morning row he keeps it (Q-shifts).
    const next = placeAtm(rows, `van:${V1}`, 'specialist1', S2, null);
    expect(rowOf(next, `van:${V1}`).slots.specialist1).toEqual([S2]);
    expect(rowOf(next, `van:${V6}:evening`).slots.specialist1).toEqual([S2]);
    expect(
      atmSeatsOf(next, S2)
        .map((seat) => seat.shift)
        .sort(),
    ).toEqual(['evening', 'morning']);
  });

  it('a morning person placed on another morning row moves there', () => {
    const next = placeAtm(rows, `van:${V1}`, 'specialist2', S3, null);
    expect(rowOf(next, `van:${V1}`).slots.specialist2).toEqual([S3]);
    expect(rowOf(next, 'loose:r9000000000000000000a009').slots.specialist1).toEqual([]);
  });

  it('a «صباحي ومسائي» seat clashes with both: placed on an evening row, he leaves it', () => {
    const next = placeAtm(rows, `van:${V6}:evening`, 'captain', L1, null);
    expect(rowOf(next, `van:${V6}:evening`).slots.captain).toEqual([L1]);
    expect(rowOf(next, `van:${V2}`).slots.captain).toEqual([]);
  });

  it('moves him off another slot of the target row', () => {
    const next = placeAtm(rows, `van:${V2}`, 'specialist2', S1, null);
    expect(rowOf(next, `van:${V2}`).slots).toMatchObject({ specialist1: [], specialist2: [S1] });
  });

  it('a filled slot refuses — the same array, nobody displaced', () => {
    expect(placeAtm(rows, `van:${V2}`, 'captain', L2, null)).toBe(rows);
    expect(placeAtm(rows, `van:${V2}`, 'captain', L1, null)).toBe(rows);
  });

  it('the ✕ takes off that seat only; with no row named, every seat', () => {
    const both = placeAtm(rows, `van:${V1}`, 'specialist1', S2, null);
    expect(atmSeatsOf(freeAtm(both, S2, `van:${V1}`), S2)).toEqual([
      { key: `van:${V6}:evening`, slot: 'specialist1', shift: 'evening' },
    ]);
    expect(atmSeatsOf(freeAtm(both, S2), S2)).toEqual([]);
  });
});

describe('setShift — DA-7', () => {
  const rows = toAtmRows(board());

  it('a main row toggles «صباحي» ⇄ «صباحي ومسائي»', () => {
    const next = setShift(rows, `van:${V1}`, 'both');
    expect(isShiftRefusal(next)).toBe(false);
    expect(rowOf(next as AtmPlanRow[], `van:${V1}`).shift).toBe('both');
    expect(
      rowOf(setShift(next as AtmPlanRow[], `van:${V1}`, 'morning') as AtmPlanRow[], `van:${V1}`)
        .shift,
    ).toBe('morning');
  });

  it('refuses «صباحي ومسائي» while the van has an evening row', () => {
    expect(setShift(rows, `van:${V6}`, 'both')).toEqual({ refused: 'eveningExists' });
  });

  it('refuses a switch that seats a person twice in one shift, naming him', () => {
    const seated = placeAtm(rows, `van:${V1}`, 'specialist1', S2, null);
    expect(setShift(seated, `van:${V1}`, 'both')).toEqual({
      refused: 'personClash',
      employeeId: S2,
    });
  });

  it('an evening row has no switch; a main row is never made «مسائي»', () => {
    expect(setShift(rows, `van:${V6}:evening`, 'morning')).toBe(rows);
    expect(setShift(rows, `van:${V1}`, 'evening')).toBe(rows);
  });

  it('a row without a van takes any of the three — «مسائي» drops its colour (DA-10)', () => {
    const coloured = rows.map((row) =>
      row.vehicleId === null ? { ...row, rowColour: 'navy' as AtmPlanRow['rowColour'] } : row,
    );
    const next = setShift(coloured, 'loose:r9000000000000000000a009', 'evening');
    expect(rowOf(next as AtmPlanRow[], 'loose:r9000000000000000000a009')).toMatchObject({
      shift: 'evening',
      rowColour: null,
    });
  });
});

describe('discardAtmRow — the bin (DA-8)', () => {
  const rows = toAtmRows(board());

  it('empties a roster van’s main row back to a blank «صباحي» row; its evening row stays', () => {
    const next = discardAtmRow(rows, `van:${V6}`);
    expect(rowOf(next, `van:${V6}`)).toMatchObject({
      shift: 'morning',
      slots: { captain: [], specialist1: [], specialist2: [] },
    });
    expect(next.some((row) => row.key === `van:${V6}:evening`)).toBe(true);
    expect(rowOf(discardAtmRow(rows, `van:${V2}`), `van:${V2}`).shift).toBe('morning');
  });

  it('deletes an off-roster van’s main row with its evening row, in one step', () => {
    const next = discardAtmRow(rows, `van:${V3}`);
    expect(next.some((row) => row.vehicleId === V3)).toBe(false);
  });

  it('deletes an evening row (its main row stays) and a row without a van', () => {
    const next = discardAtmRow(rows, `van:${V6}:evening`);
    expect(next.map((row) => row.key)).not.toContain(`van:${V6}:evening`);
    expect(next.map((row) => row.key)).toContain(`van:${V6}`);
    expect(
      discardAtmRow(rows, 'loose:r9000000000000000000a009').map((row) => row.key),
    ).not.toContain('loose:r9000000000000000000a009');
  });

  it('an off-roster van’s evening row goes with the blank «صباحي» row drawn above it — nothing new is saved', () => {
    // V3: off the roster, only its evening row saved; the bin on that row.
    const next = discardAtmRow(rows, `van:${V3}:evening`);
    expect(next.some((row) => row.vehicleId === V3)).toBe(false);
    expect(atmChangeCount(next, rows)).toBe(1);
    expect(
      toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], next).body.rows.some(
        (row) => row.vehicleId === V3,
      ),
    ).toBe(false);
  });

  it('a new «مسائي» row given a free off-roster van, then binned, leaves nothing to save', () => {
    const evening = setShift([...rows, vehiclelessAtmRow(1)], 'new:1', 'evening');
    if (isShiftRefusal(evening)) throw new Error('a row without a van takes «مسائي»');
    const choice = atmVanChoices(evening, rows, board().freeVans, 'new:1', new Set([V5])).find(
      (candidate) => candidate.vehicleId === V4,
    );
    if (choice === undefined) throw new Error('V4 is offered');
    const given = giveAtmVan(evening, 'new:1', choice);
    expect(rowOf(given, `van:${V4}`)).toMatchObject({ crewId: null, onRoster: false });
    const binned = discardAtmRow(given, 'new:1');
    expect(binned.some((row) => row.vehicleId === V4)).toBe(false);
    expect(atmChangeCount(binned, rows)).toBe(0);
    expect(
      toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], binned).body.rows.some(
        (row) => row.vehicleId === V4,
      ),
    ).toBe(false);
  });

  it('an evening row’s bin keeps its van’s main row that is saved, or holds something', () => {
    // V6 (roster) keeps its saved main row; an off-roster van's saved or filled main row stays too.
    expect(discardAtmRow(rows, `van:${V6}:evening`).map((row) => row.key)).toContain(`van:${V6}`);
    const offRoster = rows.map((row) => (row.vehicleId === V6 ? { ...row, onRoster: false } : row));
    expect(discardAtmRow(offRoster, `van:${V6}:evening`).map((row) => row.key)).toContain(
      `van:${V6}`,
    );
    const filled = rows.map((row) =>
      row.key === `van:${V3}` ? { ...row, plannedTime: '07:00' } : row,
    );
    expect(discardAtmRow(filled, `van:${V3}:evening`).map((row) => row.key)).toEqual(
      expect.arrayContaining([`van:${V3}`]),
    );
  });
});

describe('canAddEvening / addEvening — «+» (DA-9)', () => {
  const rows = toAtmRows(board());

  it('shows on a van’s «صباحي» main row with no evening row; not on «صباحي ومسائي», nor twice', () => {
    expect(canAddEvening(rows, rowOf(rows, `van:${V1}`))).toBe(true);
    expect(canAddEvening(rows, rowOf(rows, `van:${V2}`))).toBe(false);
    expect(canAddEvening(rows, rowOf(rows, `van:${V6}`))).toBe(false);
    expect(canAddEvening(rows, rowOf(rows, 'loose:r9000000000000000000a009'))).toBe(false);
  });

  it('never on a van the save takes for no new seat: no longer ATM, or off the roster in the workshop (DA-14)', () => {
    const v1 = rowOf(rows, `van:${V1}`);
    expect(canAddEvening(rows, { ...v1, isAtmVan: false })).toBe(false);
    const offRoster = { ...v1, onRoster: false };
    expect(canAddEvening(rows, offRoster, new Set([V1]))).toBe(false);
    expect(canAddEvening(rows, offRoster, new Set([V5]))).toBe(true);
    // On the roster, the workshop does not refuse (the CIT rule).
    expect(canAddEvening(rows, v1, new Set([V1]))).toBe(true);
  });

  it('adds a blank «مسائي» row of the same van right after it, its facts copied', () => {
    const next = addEvening(rows, `van:${V1}`, 3);
    const keys = next.map((row) => row.key);
    expect(keys[keys.indexOf(`van:${V1}`) + 1]).toBe('new:3');
    expect(rowOf(next, 'new:3')).toMatchObject({
      vehicleId: V1,
      vehicleCode: 'ATM-T01',
      onRoster: true,
      shift: 'evening',
      crewId: null,
      drivers: rowOf(rows, `van:${V1}`).drivers,
    });
    expect(addEvening(next, `van:${V1}`, 4)).toBe(next);
  });
});

describe('atmVanChoices — per shift (§10.11)', () => {
  const rows = [
    ...toAtmRows(board()),
    vehiclelessAtmRow(1),
    { ...vehiclelessAtmRow(2), shift: 'evening' as const },
  ];
  const original = toAtmRows(board());
  const free = board().freeVans;
  const shop = new Set([V5]);

  it('a morning row: the roster vans whose main row is blank, merged into; then the others by code', () => {
    const choices = atmVanChoices(rows, original, free, 'new:1', shop);
    // V3 is held for its evening only: its blank main row is merged into.
    expect(choices.map((choice) => [choice.vehicleId, choice.group, choice.vanKey])).toEqual([
      [V1, 'roster', `van:${V1}`],
      [V3, 'other', `van:${V3}`],
      [V4, 'other', null],
      [V5, 'other', null],
    ]);
    expect(choices.find((choice) => choice.vehicleId === V5)?.pickable).toBe(false);
  });

  it('an evening row: the vans whose evening slot is free — never one with «صباحي ومسائي»', () => {
    const choices = atmVanChoices(rows, original, free, 'new:2', shop);
    expect(choices.map((choice) => [choice.vehicleId, choice.vanKey])).toEqual([
      [V1, null],
      [V4, null],
      [V5, null],
    ]);
  });

  it('offers nothing to a row with a van, and never a van no longer ATM (DA-14)', () => {
    expect(atmVanChoices(rows, original, free, `van:${V1}`, shop)).toEqual([]);
    const notAtm = rows.map((row) => (row.vehicleId === V1 ? { ...row, isAtmVan: false } : row));
    expect(
      atmVanChoices(notAtm, original, free, 'new:1', shop).map((c) => c.vehicleId),
    ).not.toContain(V1);
  });
});

describe('giveAtmVan — the three cases', () => {
  const base = [
    ...toAtmRows(board()),
    { ...vehiclelessAtmRow(1), slots: { captain: [L2], specialist1: [], specialist2: [] } },
  ];
  const original = toAtmRows(board());
  const pick = (rows: readonly AtmPlanRow[], key: string, vehicleId: string) => {
    const choice = atmVanChoices(rows, original, board().freeVans, key, new Set([V5])).find(
      (candidate) => candidate.vehicleId === vehicleId,
    );
    if (choice === undefined) throw new Error(`not offered: ${vehicleId}`);
    return giveAtmVan(rows, key, choice);
  };

  it('a main shift merges into the van’s blank main row, the saved id riding along', () => {
    const rows = [...toAtmRows(board())];
    const next = pick(rows, 'loose:r9000000000000000000a009', V1);
    expect(next.some((row) => row.key === 'loose:r9000000000000000000a009')).toBe(false);
    expect(rowOf(next, `van:${V1}`)).toMatchObject({
      crewId: 'r9000000000000000000a009',
      slots: { specialist1: [S3] },
    });
  });

  it('an evening row becomes the van’s evening row — under a blank «صباحي» row for a free van', () => {
    const evening = base.map((row) =>
      row.key === 'new:1' ? { ...row, shift: 'evening' as const } : row,
    );
    const onRoster = pick(evening, 'new:1', V1);
    expect(rowOf(onRoster, 'new:1')).toMatchObject({ vehicleId: V1, shift: 'evening' });
    const onFree = pick(evening, 'new:1', V4);
    expect(rowOf(onFree, `van:${V4}`)).toMatchObject({
      vehicleId: V4,
      shift: 'morning',
      crewId: null,
    });
    expect(
      orderAtmRows(onFree)
        .map((row) => row.key)
        .slice(-2),
    ).toEqual([`van:${V4}`, 'new:1']);
  });

  it('a main shift on a van with no row on screen takes it where it stands', () => {
    const next = pick(base, 'new:1', V4);
    expect(rowOf(next, 'new:1')).toMatchObject({
      vehicleId: V4,
      vehicleCode: 'ATM-T04',
      onRoster: false,
      isAtmVan: true,
    });
    // Refused when not pickable (the workshop) — the same array.
    const shop = atmVanChoices(base, original, board().freeVans, 'new:1', new Set([V5])).find(
      (choice) => choice.vehicleId === V5,
    );
    expect(shop === undefined ? base : giveAtmVan(base, 'new:1', shop)).toBe(base);
    // «إزالة السيارة» takes a van given here off again.
    expect(rowOf(atmReleaseVan(next, original, 'new:1'), 'new:1').vehicleId).toBeNull();
  });
});

describe('toAtmPlan — the content rule, the keys, `filedAs` sent back', () => {
  const answered = board();
  const rows = toAtmRows(answered);

  it('sends every row that is content, in the drawn order, and the board’s version and filedAs', () => {
    const plan = toAtmPlan('2099-01-15', BRANCH, answered.version, answered.filedAs, rows);
    expect(plan.body).toMatchObject({ branchId: BRANCH, date: '2099-01-15', version: 4 });
    expect(plan.body.filedAs).toEqual([BRANCH, LINKED]);
    // V1's blank «صباحي» row (a roster van) and V3's blank main row (its evening row holds the van)
    // are not sent.
    expect(plan.keys).toEqual([
      `van:${V2}`,
      `van:${V6}`,
      `van:${V6}:evening`,
      `van:${V3}:evening`,
      'loose:r9000000000000000000a009',
    ]);
    expect(plan.body.rows[0]).toEqual({
      id: 'r9000000000000000000a002',
      vehicleId: V2,
      shift: 'both',
      sectorId: null,
      direction: null,
      plannedTime: null,
      shiftTypeId: null,
      rowColour: null,
      leaderEmployeeId: L1,
      specialist1EmployeeId: S1,
      specialist2EmployeeId: null,
    });
  });

  it('a blank evening row and an off-roster van with no evening row are content; a blank row without a van is not', () => {
    const more = [
      ...addEvening(rows, `van:${V1}`, 1),
      vehiclelessAtmRow(2),
      { ...vehiclelessAtmRow(3), vehicleId: V4, vehicleCode: 'ATM-T04', isAtmVan: true },
    ];
    const keys = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], more).keys;
    expect(keys).toContain('new:1');
    expect(keys).toContain('new:3');
    expect(keys).not.toContain('new:2');
    expect(keys).not.toContain(`van:${V1}`);
  });

  it('a new row without a van whose only change is its shift is not content — the server skips it', () => {
    for (const shift of ['evening', 'both'] as const) {
      const more = [...rows, { ...vehiclelessAtmRow(9), shift }];
      expect(atmChangeCount(more, rows), shift).toBe(0);
      expect(toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], more).keys, shift).not.toContain('new:9');
      // With a person or a field it is.
      const filled = [...rows, { ...vehiclelessAtmRow(9), shift, plannedTime: '18:00' }];
      expect(atmChangeCount(filled, rows), shift).toBe(1);
      expect(toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], filled).keys, shift).toContain('new:9');
    }
    // A SAVED row without a van keeps its shift-only content: the server updates it.
    const loose = 'loose:r9000000000000000000a009';
    const shiftOnly = rows.map((row) =>
      row.key === loose
        ? {
            ...row,
            shift: 'evening' as const,
            slots: { captain: [], specialist1: [], specialist2: [] },
          }
        : row,
    );
    expect(toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], shiftOnly).keys).toContain(loose);
  });

  it('«حفظ (n)» counts the rows that differ and the saved rows gone', () => {
    expect(atmChangeCount(rows, rows)).toBe(0);
    expect(atmChangeCount([...rows, vehiclelessAtmRow(9)], rows)).toBe(0);
    expect(atmChangeCount(addEvening(rows, `van:${V1}`, 1), rows)).toBe(1);
    expect(atmChangeCount(discardAtmRow(rows, `van:${V3}`), rows)).toBe(1);
    const sector = rows.map((row) =>
      row.key === `van:${V2}` ? { ...row, sectorId: 'z9000000000000000000a001' } : row,
    );
    expect(atmChangeCount(sector, rows)).toBe(1);
  });
});

describe('rebaseAtmDraft — another desk’s answer under the draft', () => {
  const base = toAtmRows(board());

  it('untouched → the next answer itself', () => {
    const next = toAtmRows(board({ version: 5 }));
    expect(rebaseAtmDraft(base, base, next)).toBe(next);
  });

  it('keeps a touched row, and adds another desk’s evening row', () => {
    const mine = rebaseAtmDraft(
      placeAtm(base, `van:${V1}`, 'captain', L2, { key: `van:${V6}`, slot: 'captain' }),
      base,
      toAtmRows(
        board({
          vans: board().vans.map((one) =>
            one.vehicleId === V1
              ? {
                  ...one,
                  evening: saved('r9000000000000000000a031', { vehicleId: V1, shift: 'evening' }),
                }
              : one,
          ),
        }),
      ),
    );
    expect(rowOf(mine, `van:${V1}`).slots.captain).toEqual([L2]);
    expect(rowOf(mine, `van:${V6}`).slots.captain).toEqual([]);
    expect(rowOf(mine, `van:${V1}:evening`).crewId).toBe('r9000000000000000000a031');
  });
});

describe('atmPlanRefusal — every detail code, on its row and box', () => {
  const rows = toAtmRows(board());
  const sent = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], rows);
  const name = (employeeId: string): string => `name:${employeeId}`;
  const vans = (vehicleId: string): string | null => (vehicleId === V2 ? 'ATM-T02' : null);
  const fail = (code: string, field: string, detailCode: string, message: string) =>
    new ApiError(code, 'refused', 422, [{ field, code: detailCode, message }]);

  it.each(['DUPLICATE_ROW_ID', 'VAN_SHIFT_TAKEN', 'EVENING_ROW_COLOUR'])(
    'a CUSTOM detail carries the plan code %s in its message',
    (plan) => {
      const field =
        plan === 'DUPLICATE_ROW_ID' ? 'id' : plan === 'VAN_SHIFT_TAKEN' ? 'shift' : 'rowColour';
      const refusal = atmPlanRefusal(
        fail(ErrorCodes.VALIDATION_FAILED, `body.rows.1.${field}`, 'CUSTOM', plan),
        sent,
        name,
        vans,
      );
      expect(refusal).toMatchObject({
        key: `van:${V6}`,
        message: { key: `atm.crew.refusal.plan.${plan}` },
      });
    },
  );

  it.each(['SAME_PERSON_IN_ROW', 'PERSON_SHIFT_TAKEN'])(
    '%s names the person the browser sent in that row’s slot',
    (plan) => {
      const refusal = atmPlanRefusal(
        fail(ErrorCodes.VALIDATION_FAILED, 'body.rows.0.specialist1EmployeeId', 'CUSTOM', plan),
        sent,
        name,
        vans,
      );
      expect(refusal).toEqual({
        key: `van:${V2}`,
        box: 'specialist1',
        employeeId: S1,
        message: { key: `atm.crew.refusal.plan.${plan}`, vars: { name: `name:${S1}` } },
      });
    },
  );

  it.each([
    ['id', 'UNKNOWN_ROW', 'row'],
    ['direction', 'TOO_SMALL', 'direction'],
    ['direction', 'TOO_BIG', 'direction'],
  ])('a detail %s with its own code %s', (field, code, box) => {
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.VALIDATION_FAILED, `body.rows.2.${field}`, code, 'x'),
        sent,
        name,
        vans,
      ),
    ).toMatchObject({
      key: `van:${V6}:evening`,
      box,
      message: { key: `atm.crew.refusal.plan.${code}` },
    });
  });

  it.each(['NOT_ACTIVE', 'NOT_ATM', 'OTHER_BRANCH', 'IN_WORKSHOP'])(
    'a van refused %s, by its code',
    (code) => {
      expect(
        atmPlanRefusal(
          fail(ErrorCodes.ATM_CREW_VEHICLE_REFUSED, 'body.rows.0.vehicleId', code, 'ATM-T02'),
          sent,
          name,
          vans,
        ),
      ).toEqual({
        key: `van:${V2}`,
        box: 'vehicle',
        message: { key: `atm.crew.refusal.vehicle.${code}`, vars: { code: 'ATM-T02' } },
      });
    },
  );

  it('a van Fleet does not know is named by the row’s van, not by the id', () => {
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_VEHICLE_REFUSED, 'body.rows.0.vehicleId', 'NOT_ACTIVE', V2),
        sent,
        name,
        vans,
      )?.message.vars,
    ).toEqual({ code: 'ATM-T02' });
  });

  it.each(['NOT_CREW', 'EXITED', 'ABSENT', 'ON_LEAVE', 'WRONG_SLOT'])(
    'a person refused %s, by name',
    (code) => {
      expect(
        atmPlanRefusal(
          fail(ErrorCodes.ATM_CREW_PERSON_REFUSED, 'body.rows.0.leaderEmployeeId', code, L1),
          sent,
          name,
          vans,
        ),
      ).toEqual({
        key: `van:${V2}`,
        box: 'captain',
        employeeId: L1,
        message: { key: `atm.crew.refusal.person.${code}`, vars: { name: `name:${L1}` } },
      });
    },
  );

  it('the TAKEN codes, the archived catalogs, and the refusals of the whole save', () => {
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_VEHICLE_TAKEN, 'body.rows.0.vehicleId', 'TAKEN', 'ATM-T02'),
        sent,
        name,
        vans,
      ),
    ).toMatchObject({
      key: `van:${V2}`,
      box: 'vehicle',
      message: { key: 'atm.crew.error.ATM_CREW_VEHICLE_TAKEN', vars: { code: 'ATM-T02' } },
    });
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_PERSON_TAKEN, 'body.rows.1.leaderEmployeeId', 'TAKEN', L2),
        sent,
        name,
        vans,
      ),
    ).toMatchObject({
      key: `van:${V6}`,
      employeeId: L2,
      message: { vars: { name: `name:${L2}` } },
    });
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_UNKNOWN_SECTOR, 'body.rows.1.sectorId', 'NOT_ACTIVE', 'z'),
        sent,
        name,
        vans,
      ),
    ).toMatchObject({ box: 'sector', message: { key: 'atm.crew.error.ATM_CREW_UNKNOWN_SECTOR' } });
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE, 'body.rows.1.shiftTypeId', 'NOT_ACTIVE', 't'),
        sent,
        name,
        vans,
      ),
    ).toMatchObject({
      box: 'type',
      message: { key: 'atm.crew.error.ATM_CREW_UNKNOWN_SHIFT_TYPE' },
    });
    expect(
      atmPlanRefusal(new ApiError(ErrorCodes.ATM_CREW_PLAN_STALE, 'x', 409), sent, name, vans),
    ).toEqual({
      key: null,
      box: null,
      message: { key: 'atm.crew.error.ATM_CREW_PLAN_STALE', vars: {} },
    });
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_DAY_IN_PAST, 'body.date', 'MIN_DATE', '2099-01-14'),
        sent,
        name,
        vans,
      )?.message.key,
    ).toBe('atm.crew.error.ATM_CREW_DAY_IN_PAST');
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.VALIDATION_FAILED, 'body.branchId', 'OUT_OF_REACH', BRANCH),
        sent,
        name,
        vans,
      )?.message.key,
    ).toBe('atm.crew.refusal.OUT_OF_REACH');
    expect(atmPlanRefusal(new ApiError('INTERNAL', 'x', 500), sent, name, vans)).toBeNull();
  });
});

describe('the people, the marks, the names', () => {
  it('atmCrewMember: a leader is a green «قائد», a specialist a red one — no flag held', () => {
    const leader = atmCrewMember(person(L1, { role: 'leader' }));
    const specialist = atmCrewMember(person(S1));
    expect(crewRoleOf(leader.requirements)).toBe('captain');
    expect(crewRoleOf(specialist.requirements)).toBe('specialist');
    expect(planPoolOf(leader)).toBe('captains');
    expect(planPoolOf(specialist)).toBe('specialists');
    expect(leader).toMatchObject({ hasWeapon: false, hasLicense: false, assignedVehicleId: null });
    expect(atmCrewMember(person(S1, { availability: 'absent' })).availability).toBe('absent');
  });

  // §20 — the owner, 2026-12-06: «الصراف الالى … هيعلم على الناس بس اللى عنده ان يكون قائد او
  // اخصائى». The role is only the one recorded on «القادة والأخصائيون»: somebody with none is in
  // neither pool (D7's specialist no longer fills the pools), though seated he still reads red.
  it('atmCrewMember: nobody unrecorded is in either pool; seated, he still reads a specialist (D7)', () => {
    const unrecorded = atmCrewMember(person(S1, { role: 'specialist', roleRecorded: false }));
    expect(planPoolOf(unrecorded)).toBeNull();
    expect(crewRoleOf(unrecorded.requirements)).toBe('specialist');
    expect(planPoolOf(atmCrewMember(person(S1, { role: 'specialist' })))).toBe('specialists');
    const pools = (members: OperationsCrewMemberDto[]) =>
      PLAN_POOLS.map((pool) =>
        listPool(members, pool, [], { search: '', flags: [] }).listed.map((m) => m.employeeId),
      );
    expect(
      pools([
        atmCrewMember(person(L1, { role: 'leader' })),
        unrecorded,
        atmCrewMember(person(S2, { role: 'specialist' })),
      ]),
    ).toEqual([[L1], [S2]]);
  });

  // §21 (RT-7, RT-16) — a reserve reaches the CIT pieces as a «قائد» only: in «القادة», marked,
  // fitting «القائد» alone; his tone and word are P7's.
  it('atmCrewMember: a reserve is `isCaptain`, not `isSpecialist`', () => {
    const reserve = atmCrewMember(person(S1, { role: 'reserve' }));
    expect(reserve.requirements?.isCaptain).toBe(true);
    expect(reserve.requirements?.isSpecialist).toBe(false);
    expect(crewRoleOf(reserve.requirements)).toBe('captain');
    expect(planPoolOf(reserve)).toBe('captains');
  });

  it('citRoleOf and atmWrongSlotOf read a reserve as a leader', () => {
    expect(citRoleOf('reserve')).toBe('captain');
    expect(citRoleOf('leader')).toBe('captain');
    expect(citRoleOf('specialist')).toBe('specialist');
    expect(atmWrongSlotOf('reserve', 'specialist1')).toBe('notSpecialist');
    expect(atmWrongSlotOf('reserve', 'specialist2')).toBe('notSpecialist');
    expect(atmWrongSlotOf('reserve', 'captain')).toBeNull();
  });

  it('B2 marks only a leader in a specialist’s slot', () => {
    expect(atmWrongSlotOf('specialist', 'captain')).toBeNull();
    expect(atmWrongSlotOf('leader', 'specialist1')).toBe('notSpecialist');
    expect(atmWrongSlotOf('leader', 'captain')).toBeNull();
    expect(ATM_SWAP_MODEL.fits('specialist', 'captain')).toBe(true);
    expect(ATM_SWAP_MODEL.fits('captain', 'specialist2')).toBe(false);
    expect(ATM_SWAP_MODEL.capacity).toBe(1);
    expect(ATM_SWAP_MODEL.fields).toEqual([
      'sectorId',
      'direction',
      'plannedTime',
      'shiftTypeId',
      'rowColour',
    ]);
  });

  it('atmLooseNumber numbers the rows without a van within the board, then the ones added here', () => {
    const rows = [...toAtmRows(board()), vehiclelessAtmRow(1)];
    expect(atmLooseNumber(rows, 'loose:r9000000000000000000a009')).toBe(1);
    expect(atmLooseNumber(rows, 'new:1')).toBe(2);
    expect(atmLooseNumber(rows, `van:${V1}`)).toBeNull();
  });

  it('atmRowShortfall and its words (DA-16)', () => {
    const rows = toAtmRows(board());
    const t = (key: string): string => translate('ar', key);
    expect(atmRowShortfall(rowOf(rows, `van:${V1}`))).toBeNull();
    expect(atmRowShortfall(rowOf(rows, `van:${V2}`))).toEqual({ leader: false, specialists: 1 });
    expect(atmShortWords(atmRowShortfall(rowOf(rows, `van:${V2}`)), t)).toBe('ينقصها أخصائي');
    const loose = rowOf(rows, 'loose:r9000000000000000000a009');
    expect(atmShortWords(atmRowShortfall(loose), t)).toBe('لا يوجد قائد بعد · ينقصها أخصائي');
    const full = { ...loose, slots: { captain: [L1], specialist1: [S1], specialist2: [S2] } };
    expect(atmRowShortfall(full)).toBeNull();
  });
});

// §21 (RT-10) — the owner, 2026-12-08: «الاحتياطى يظهر مكان القائد بس فى الاخر خالص». The leaders'
// pool lists the leaders (free, placed, away), THEN the reserves (free, placed, away); the counts add
// both parts before the search; the search narrows both. «الأخصائيون» is `listPool` as before.
describe('atmPoolListing — the reserves at the very end of «القادة»', () => {
  const L3 = 'e9000000000000000000a003';
  const R1 = 'e9000000000000000000a021';
  const R2 = 'e9000000000000000000a022';
  const R3 = 'e9000000000000000000a023';
  const crew = [
    person(R1, { role: 'reserve' }),
    person(L1, { role: 'leader' }),
    person(R2, { role: 'reserve', availability: 'absent' }),
    person(L2, { role: 'leader', availability: 'onLeave' }),
    person(R3, { role: 'reserve' }),
    person(L3, { role: 'leader' }),
    person(S1),
    person(S2),
  ].map(atmCrewMember);
  const reserves = new Set([R1, R2, R3]);
  const isReserve = (employeeId: string): boolean => reserves.has(employeeId);
  // L3 and R3 are placed on a row of the draft.
  const rows: AtmPlanRow[] = [
    {
      ...vehiclelessAtmRow(1),
      slots: { captain: [L3], specialist1: [], specialist2: [] },
    },
    {
      ...vehiclelessAtmRow(2),
      slots: { captain: [R3], specialist1: [], specialist2: [] },
    },
  ];
  const none = { search: '', flags: [] };
  const ids = (list: readonly OperationsCrewMemberDto[]) => list.map((m) => m.employeeId);

  it('the leaders free, placed, away, then the reserves free, placed, away', () => {
    const listing = atmPoolListing(crew, 'captains', rows, none, isReserve);
    expect(ids(listing.listed)).toEqual([L1, L3, L2]);
    expect(ids(listing.reserves.listed)).toEqual([R1, R3, R2]);
  });

  it('counts both parts before the search; `reserves.total` every reserve', () => {
    const listing = atmPoolListing(
      crew,
      'captains',
      rows,
      { search: 'a021', flags: [] },
      isReserve,
    );
    expect(listing.total).toBe(6);
    // «متاح N»: on no row and not away — L1 and R1.
    expect(listing.free).toBe(2);
    expect(listing.reserves.total).toBe(3);
  });

  it('the search narrows both: none left of the reserves, or none of the leaders', () => {
    const leadersOnly = atmPoolListing(
      crew,
      'captains',
      rows,
      { search: 'a001', flags: [] },
      isReserve,
    );
    expect(ids(leadersOnly.listed)).toEqual([L1]);
    expect(leadersOnly.reserves.listed).toEqual([]);
    expect(leadersOnly.reserves.total).toBe(3);
    const reserveOnly = atmPoolListing(
      crew,
      'captains',
      rows,
      { search: 'a022', flags: [] },
      isReserve,
    );
    expect(reserveOnly.listed).toEqual([]);
    expect(ids(reserveOnly.reserves.listed)).toEqual([R2]);
  });

  it('no reserve in the branch: an empty tail', () => {
    const listing = atmPoolListing(crew, 'captains', rows, none, () => false);
    expect(listing.reserves).toEqual({ listed: [], total: 0 });
  });

  it('«الأخصائيون»: `listPool` as before, with no tail', () => {
    const listing = atmPoolListing(crew, 'specialists', rows, none, isReserve);
    const cit = listPool(crew, 'specialists', rows, none);
    expect(ids(listing.listed)).toEqual(ids(cit.listed));
    expect(listing.total).toBe(cit.total);
    expect(listing.free).toBe(cit.free);
    expect(listing.reserves).toEqual({ listed: [], total: 0 });
  });
});
