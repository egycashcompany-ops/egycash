// «لوحة تشغيلة الصراف الآلي» — the row model (docs/12-planning/atm-crew-board.md §10.7, §12.7): every
// function of the table, pinned. Every id, code, plate and name below is invented.
import { describe, expect, it } from 'vitest';
import {
  ATM_CREW_PAIR_TOKEN,
  ErrorCodes,
  atmCrewPlanIssues,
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
  atmCardHalves,
  atmChangeCount,
  atmCrewMember,
  atmLooseNumber,
  atmPartnerOf,
  atmPlanRefusal,
  atmPoolListing,
  atmReleaseVan,
  atmRowShortfall,
  atmSeatsOf,
  atmSentRows,
  atmShortWords,
  atmVanChoices,
  atmWrongSlotOf,
  canAddEvening,
  citRoleOf,
  discardAtmRow,
  freeAtm,
  giveAtmVan,
  isShiftRefusal,
  isTiedEvening,
  newAtmPairToken,
  orderAtmRows,
  placeAtm,
  rebaseAtmDraft,
  patchAtmRow,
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
/** A pair token (rev 5), as `newAtmPairToken` mints them. */
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TOKEN2 = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';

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
  projection: null,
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

  it('a row without a van takes any of the three — and keeps its colour through them (2026-12-08)', () => {
    // «لما بختار عربيه مسائى بيشيل اللون اللى احدد وانا مش عاوز كدا»: a shift is not a colour.
    const coloured = rows.map((row) =>
      row.vehicleId === null ? { ...row, rowColour: 'navy' as AtmPlanRow['rowColour'] } : row,
    );
    const key = 'loose:r9000000000000000000a009';
    const evening = setShift(coloured, key, 'evening') as AtmPlanRow[];
    expect(rowOf(evening, key)).toMatchObject({ shift: 'evening', rowColour: 'navy' });
    const back = setShift(evening, key, 'morning') as AtmPlanRow[];
    expect(rowOf(back, key)).toMatchObject({ shift: 'morning', rowColour: 'navy' });
    const both = setShift(back, key, 'both') as AtmPlanRow[];
    expect(rowOf(both, key)).toMatchObject({ shift: 'both', rowColour: 'navy' });
  });

  it('an evening row takes the colour picked on it, and «بدون لون» (2026-12-08)', () => {
    const key = 'loose:r9000000000000000000a009';
    const evening = setShift(rows, key, 'evening') as AtmPlanRow[];
    const sky = patchAtmRow(evening, key, { rowColour: 'sky' });
    expect(rowOf(sky, key)).toMatchObject({ shift: 'evening', rowColour: 'sky' });
    expect(rowOf(patchAtmRow(sky, key, { rowColour: null }), key)?.rowColour).toBeNull();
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

  it('shows on a «صباحي» row with no evening row — a van’s, and (rev 5) one without a van; not on «صباحي ومسائي», nor twice', () => {
    expect(canAddEvening(rows, rowOf(rows, `van:${V1}`))).toBe(true);
    expect(canAddEvening(rows, rowOf(rows, `van:${V2}`))).toBe(false);
    expect(canAddEvening(rows, rowOf(rows, `van:${V6}`))).toBe(false);
    // Rev 5 — «لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه».
    expect(canAddEvening(rows, rowOf(rows, 'loose:r9000000000000000000a009'))).toBe(true);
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
    const next = addEvening(rows, `van:${V1}`, 3, TOKEN);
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
    expect(addEvening(next, `van:${V1}`, 4, TOKEN)).toBe(next);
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

// ── Rev 5 — a pair: a «صباحي» row without a van and the «مسائي» row «+» added for it ─────────────
describe('a pair without a van (rev 5) — «+», the van to both, the card', () => {
  // The owner, 2026-12-08: «لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه ولما احط
  // العربيه تتحطلهم فيهم الاتنين» and «العربيه تكون اكنها كارد على بعضه».
  const LOOSE = 'loose:r9000000000000000000a009';
  const rows = toAtmRows(board());
  const paired = addEvening(rows, LOOSE, 7, TOKEN);
  const original = toAtmRows(board());
  const choose = (from: readonly AtmPlanRow[], key: string, vehicleId: string) =>
    atmVanChoices(from, original, board().freeVans, key, new Set([V5])).find(
      (choice) => choice.vehicleId === vehicleId,
    );

  it('mints 32 hex digits, as the contract takes them', () => {
    const one = newAtmPairToken();
    expect(one).toMatch(ATM_CREW_PAIR_TOKEN);
    expect(newAtmPairToken()).not.toBe(one);
    expect(TOKEN).toMatch(ATM_CREW_PAIR_TOKEN);
    expect(TOKEN2).toMatch(ATM_CREW_PAIR_TOKEN);
  });

  it('«+» ties the row and a blank «مسائي» row right after it, by the token; never twice', () => {
    const keys = paired.map((row) => row.key);
    expect(keys[keys.indexOf(LOOSE) + 1]).toBe('new:7');
    expect(rowOf(paired, LOOSE).pairToken).toBe(TOKEN);
    expect(rowOf(paired, 'new:7')).toMatchObject({
      vehicleId: null,
      shift: 'evening',
      crewId: null,
      pairToken: TOKEN,
      slots: { captain: [], specialist1: [], specialist2: [] },
    });
    expect(atmPartnerOf(paired, rowOf(paired, LOOSE))?.key).toBe('new:7');
    expect(atmPartnerOf(paired, rowOf(paired, 'new:7'))?.key).toBe(LOOSE);
    expect(isTiedEvening(paired, rowOf(paired, 'new:7'))).toBe(true);
    expect(canAddEvening(paired, rowOf(paired, LOOSE))).toBe(false);
    expect(addEvening(paired, LOOSE, 8, TOKEN2)).toBe(paired);
    // Only on «صباحي»: not on a row without a van in «مسائي» or «صباحي ومسائي».
    for (const shift of ['evening', 'both'] as const) {
      const other = { ...vehiclelessAtmRow(9), shift };
      expect(canAddEvening([...rows, other], other)).toBe(false);
    }
  });

  it('a token no other row answers ties nothing: «+» offered, a fresh token for both', () => {
    const lone = rows.map((row) => (row.key === LOOSE ? { ...row, pairToken: TOKEN2 } : row));
    expect(atmPartnerOf(lone, rowOf(lone, LOOSE))).toBeNull();
    expect(canAddEvening(lone, rowOf(lone, LOOSE))).toBe(true);
    const next = addEvening(lone, LOOSE, 7, TOKEN);
    expect(rowOf(next, LOOSE).pairToken).toBe(TOKEN);
    expect(rowOf(next, 'new:7').pairToken).toBe(TOKEN);
  });

  it('a saved pair comes back drawn as one — its «مسائي» row directly under its «صباحي» row', () => {
    const answer = board({
      vehiclelessRows: [
        saved('r9000000000000000000a031', { pairToken: TOKEN }),
        saved('r9000000000000000000a032', { leaderEmployeeId: L2 }),
        saved('r9000000000000000000a033', { shift: 'evening', pairToken: TOKEN }),
      ],
    });
    const drawn = orderAtmRows(toAtmRows(answer)).map((row) => row.key);
    expect(drawn.slice(-3)).toEqual([
      'loose:r9000000000000000000a031',
      'loose:r9000000000000000000a033',
      'loose:r9000000000000000000a032',
    ]);
    // «بدون سيارة (n)»: the «مسائي» row is named by its «صباحي» row; the next row is (2).
    const back = toAtmRows(answer);
    expect(atmLooseNumber(back, 'loose:r9000000000000000000a031')).toBe(1);
    expect(atmLooseNumber(back, 'loose:r9000000000000000000a033')).toBe(1);
    expect(atmLooseNumber(back, 'loose:r9000000000000000000a032')).toBe(2);
  });

  it('is held as a van’s two rows: the «مسائي» row has no switch, the «صباحي» row no «مسائي», «صباحي ومسائي» held', () => {
    expect(setShift(paired, 'new:7', 'morning')).toBe(paired);
    expect(setShift(paired, 'new:7', 'both')).toBe(paired);
    expect(setShift(paired, LOOSE, 'evening')).toBe(paired);
    expect(setShift(paired, LOOSE, 'both')).toEqual({ refused: 'eveningExists' });
    // A row without a van and no pair still takes any of the three.
    const free = setShift(rows, LOOSE, 'evening');
    expect(isShiftRefusal(free) ? null : rowOf(free, LOOSE).shift).toBe('evening');
  });

  it('the bin: the «صباحي» row goes with its «مسائي» row; the «مسائي» row alone, the other untied', () => {
    const both = discardAtmRow(paired, LOOSE);
    expect(both.some((row) => row.key === LOOSE || row.key === 'new:7')).toBe(false);
    const evening = discardAtmRow(paired, 'new:7');
    expect(evening.some((row) => row.key === 'new:7')).toBe(false);
    expect(rowOf(evening, LOOSE).pairToken).toBeNull();
    // Back as the server answered it: nothing to save.
    expect(atmChangeCount(evening, original)).toBe(0);
  });

  it('both rows are content, blank or not, and send the token; a token tied to nothing goes as none', () => {
    const plan = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH, LINKED], paired);
    const at = plan.keys.indexOf(LOOSE);
    expect(plan.keys[at + 1]).toBe('new:7');
    expect(plan.body.rows[at]).toMatchObject({ id: 'r9000000000000000000a009', pairToken: TOKEN });
    expect(plan.body.rows[at + 1]).toMatchObject({
      vehicleId: null,
      shift: 'evening',
      pairToken: TOKEN,
    });
    expect(plan.body.rows[at + 1]).not.toHaveProperty('id');
    expect(atmCrewPlanIssues(plan.body.rows)).toEqual([]);
    // «حفظ (2)»: the row tied, and its new «مسائي» row.
    expect(atmChangeCount(paired, original)).toBe(2);
    const lone = rows.map((row) => (row.key === LOOSE ? { ...row, pairToken: TOKEN2 } : row));
    const sent = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH, LINKED], lone);
    expect(sent.body.rows[sent.keys.indexOf(LOOSE)]).toMatchObject({ pairToken: null });
  });

  it('offers only a van both its rows may take — no evening row, its main row none or blank', () => {
    const offered = atmVanChoices(paired, original, board().freeVans, 'new:7', new Set([V5]));
    const ids = offered.map((choice) => choice.vehicleId);
    expect(ids).toContain(V1);
    expect(ids).toContain(V4);
    // V2 is «صباحي ومسائي», V6 and V3 have an evening row.
    expect(ids).not.toContain(V2);
    expect(ids).not.toContain(V6);
    expect(ids).not.toContain(V3);
    // Asked from either row, the «صباحي» row merges into the roster van's blank main row.
    expect(offered.find((choice) => choice.vehicleId === V1)?.vanKey).toBe(`van:${V1}`);
    expect(choose(paired, LOOSE, V1)?.vanKey).toBe(`van:${V1}`);
    expect(choose(paired, LOOSE, V4)?.vanKey).toBeNull();
  });

  it('a van picked on either row goes to both — merged into a roster van’s blank row, or where they stand', () => {
    const v1 = choose(paired, 'new:7', V1);
    if (v1 === undefined) throw new Error('V1 not offered');
    const merged = giveAtmVan(paired, 'new:7', v1);
    expect(merged.some((row) => row.key === LOOSE)).toBe(false);
    expect(rowOf(merged, `van:${V1}`)).toMatchObject({
      crewId: 'r9000000000000000000a009',
      slots: { specialist1: [S3] },
      shift: 'morning',
      pairToken: null,
    });
    // The row that took the van where it stands keeps its token on screen; no row with a van sends one.
    expect(rowOf(merged, 'new:7')).toMatchObject({
      vehicleId: V1,
      shift: 'evening',
      onRoster: true,
      pairToken: TOKEN,
    });
    const mergedPlan = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], merged);
    expect(mergedPlan.body.rows[mergedPlan.keys.indexOf('new:7')]).toMatchObject({
      vehicleId: V1,
      pairToken: null,
    });
    const drawn = orderAtmRows(merged).map((row) => row.key);
    expect(drawn[drawn.indexOf(`van:${V1}`) + 1]).toBe('new:7');

    const v4 = choose(paired, LOOSE, V4);
    if (v4 === undefined) throw new Error('V4 not offered');
    const taken = giveAtmVan(paired, LOOSE, v4);
    expect(rowOf(taken, LOOSE)).toMatchObject({
      vehicleId: V4,
      shift: 'morning',
      pairToken: TOKEN,
    });
    expect(rowOf(taken, 'new:7')).toMatchObject({
      vehicleId: V4,
      shift: 'evening',
      pairToken: TOKEN,
    });
    const takenPlan = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], taken);
    expect(atmCrewPlanIssues(takenPlan.body.rows)).toEqual([]);
    for (const key of [LOOSE, 'new:7']) {
      expect(takenPlan.body.rows[takenPlan.keys.indexOf(key)]).toMatchObject({
        vehicleId: V4,
        pairToken: null,
      });
    }
    // A van whose evening slot was taken meanwhile: the rows as they were.
    const meanwhile = [
      ...paired,
      { ...vehiclelessAtmRow(20), vehicleId: V4, shift: 'evening' as const },
    ];
    expect(giveAtmVan(meanwhile, LOOSE, v4)).toBe(meanwhile);
  });

  it('«إزالة السيارة» takes the van off both rows given it here — a pair again', () => {
    const v4 = choose(paired, LOOSE, V4);
    if (v4 === undefined) throw new Error('V4 not offered');
    const taken = giveAtmVan(paired, LOOSE, v4);
    const back = atmReleaseVan(taken, original, 'new:7');
    expect(rowOf(back, LOOSE)).toMatchObject({ vehicleId: null, pairToken: TOKEN });
    expect(rowOf(back, 'new:7')).toMatchObject({ vehicleId: null, pairToken: TOKEN });
    // Tied as they were saved: their saved token back, nothing new to save on them.
    const savedPair = toAtmRows(
      board({
        vehiclelessRows: [
          saved('r9000000000000000000a031', { pairToken: TOKEN }),
          saved('r9000000000000000000a033', { shift: 'evening', pairToken: TOKEN }),
        ],
      }),
    );
    const given = choose(savedPair, 'loose:r9000000000000000000a031', V4);
    if (given === undefined) throw new Error('V4 not offered');
    const onVan = giveAtmVan(savedPair, 'loose:r9000000000000000000a031', given);
    const undone = atmReleaseVan(onVan, savedPair, 'loose:r9000000000000000000a031');
    expect(rowOf(undone, 'loose:r9000000000000000000a033').pairToken).toBe(TOKEN);
    expect(atmChangeCount(undone, savedPair)).toBe(0);
    // A van taken where it stands and the evening row «+» added for it go back together, tied.
    const inPlace = giveAtmVan(rows, 'loose:r9000000000000000000a009', choose(rows, LOOSE, V4)!);
    const withEvening = addEvening(inPlace, LOOSE, 8, TOKEN);
    const released = atmReleaseVan(withEvening, original, LOOSE);
    expect(rowOf(released, 'new:8')).toMatchObject({ vehicleId: null, pairToken: TOKEN });
    expect(rowOf(released, LOOSE)).toMatchObject({ vehicleId: null, pairToken: TOKEN });
    // «+» on a van's own row holds no token: its two rows are the van's.
    const ownEvening = addEvening(rows, `van:${V1}`, 9, TOKEN2);
    expect(rowOf(ownEvening, `van:${V1}`).pairToken).toBeNull();
    expect(rowOf(ownEvening, 'new:9').pairToken).toBeNull();
  });

  it('«إزالة السيارة» never ties two rows that each took the van on their own — the other keeps it', () => {
    // The review's case: a «صباحي» row and a «مسائي» row, never a pair, each given V4 where it stands.
    const night = {
      ...vehiclelessAtmRow(30),
      shift: 'evening' as const,
      slots: { captain: [L2], specialist1: [], specialist2: [] },
    };
    const two = [...rows, night];
    const first = giveAtmVan(two, LOOSE, choose(two, LOOSE, V4)!);
    const second = giveAtmVan(first, 'new:30', choose(first, 'new:30', V4)!);
    expect(rowOf(second, 'new:30').vehicleId).toBe(V4);
    const released = atmReleaseVan(second, original, LOOSE);
    expect(rowOf(released, LOOSE)).toMatchObject({ vehicleId: null, pairToken: null });
    expect(rowOf(released, 'new:30')).toMatchObject({ vehicleId: V4, pairToken: null });
    expect(discardAtmRow(released, LOOSE).some((row) => row.key === 'new:30')).toBe(true);
  });

  it('a «صباحي ومسائي» row is tied by no token — one stored that way is sent back as none', () => {
    // A tab from before rev 5 may have switched a pair's «صباحي» row; the save refuses such a pair.
    const answer = board({
      vehiclelessRows: [
        saved('r9000000000000000000a031', { shift: 'both', pairToken: TOKEN }),
        saved('r9000000000000000000a033', {
          shift: 'evening',
          pairToken: TOKEN,
          leaderEmployeeId: L2,
        }),
      ],
    });
    const back = toAtmRows(answer);
    expect(atmPartnerOf(back, rowOf(back, 'loose:r9000000000000000000a031'))).toBeNull();
    expect(atmPartnerOf(back, rowOf(back, 'loose:r9000000000000000000a033'))).toBeNull();
    expect(isTiedEvening(back, rowOf(back, 'loose:r9000000000000000000a033'))).toBe(false);
    const plan = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], back);
    expect(
      plan.body.rows.filter((row) => row.vehicleId === null).map((row) => row.pairToken),
    ).toEqual([null, null]);
    expect(atmCrewPlanIssues(plan.body.rows)).toEqual([]);
  });

  it('the card: a main row directly above its evening row is the top, that row the bottom', () => {
    const drawn = orderAtmRows(paired);
    const halves = atmCardHalves(paired, drawn);
    expect(halves.get(`van:${V6}`)).toBe('top');
    expect(halves.get(`van:${V6}:evening`)).toBe('bottom');
    expect(halves.get(LOOSE)).toBe('top');
    expect(halves.get('new:7')).toBe('bottom');
    // V3's evening row has a blank main row above it: a card too. V1 and V2 have one row each.
    expect(halves.get(`van:${V3}`)).toBe('top');
    expect(halves.has(`van:${V1}`)).toBe(false);
    expect(halves.has(`van:${V2}`)).toBe(false);
    // A filter that hides a half leaves the other a row of its own.
    const filtered = atmCardHalves(
      paired,
      drawn.filter((row) => row.key !== `van:${V6}`),
    );
    expect(filtered.has(`van:${V6}:evening`)).toBe(false);
  });
});

describe('toAtmPlan — the content rule, the keys, `filedAs` sent back', () => {
  const answered = board();
  const rows = toAtmRows(answered);

  it('sends an evening row’s colour as picked — not null (2026-12-08)', () => {
    const key = 'loose:r9000000000000000000a009';
    const evening = patchAtmRow(setShift(rows, key, 'evening') as AtmPlanRow[], key, {
      rowColour: 'gold',
    });
    const plan = toAtmPlan('2099-01-15', BRANCH, answered.version, answered.filedAs, evening);
    expect(
      plan.body.rows.find((row) => row.shift === 'evening' && row.vehicleId === null),
    ).toMatchObject({
      rowColour: 'gold',
    });
  });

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
      // A row with a van has no pair token (rev 5): its van ties its rows.
      pairToken: null,
    });
  });

  it('a blank evening row and an off-roster van with no evening row are content; a blank row without a van is not', () => {
    const more = [
      ...addEvening(rows, `van:${V1}`, 1, TOKEN),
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
    expect(atmChangeCount(addEvening(rows, `van:${V1}`, 1, TOKEN), rows)).toBe(1);
    expect(atmChangeCount(discardAtmRow(rows, `van:${V3}`), rows)).toBe(1);
    const sector = rows.map((row) =>
      row.key === `van:${V2}` ? { ...row, sectorId: 'z9000000000000000000a001' } : row,
    );
    expect(atmChangeCount(sector, rows)).toBe(1);
  });
});

// §22 S14.4 — the save's rows, apart from the day's body: the board sends them in `toAtmPlan`, the
// body checks and words a refusal over them (`atmCrewPlanIssues`, `atmPlanRefusal`).
describe('atmSentRows — the rows «حفظ» sends, and their keys', () => {
  const answered = board();
  const rows = toAtmRows(answered);
  const LOOSE = 'loose:r9000000000000000000a009';
  /** `atmSentRows(draft)` is exactly `toAtmPlan(…, draft)`'s rows and keys. */
  const sentAsPlanned = (draft: readonly AtmPlanRow[]) => {
    const plan = toAtmPlan('2099-01-15', BRANCH, answered.version, answered.filedAs, draft);
    const sent = atmSentRows(draft);
    expect(sent.rows).toEqual(plan.body.rows);
    expect(sent.keys).toEqual(plan.keys);
    return sent;
  };

  it('a saved day', () => {
    const sent = sentAsPlanned(rows);
    expect(sent.keys).toHaveLength(5);
  });

  it('a day with van-less rows — a blank new one not sent, one with a field sent', () => {
    const sent = sentAsPlanned([
      ...rows,
      vehiclelessAtmRow(2),
      { ...vehiclelessAtmRow(3), plannedTime: '08:00' },
    ]);
    expect(sent.keys).not.toContain('new:2');
    expect(sent.keys).toContain('new:3');
  });

  it('a day with an evening row', () => {
    const sent = sentAsPlanned(addEvening(rows, `van:${V1}`, 1, TOKEN));
    expect(sent.rows[sent.keys.indexOf('new:1')]).toMatchObject({
      vehicleId: V1,
      shift: 'evening',
      pairToken: null,
    });
  });

  it('a day with a van-less pair — its token sent while the pair is whole; a lone token as none', () => {
    const paired = sentAsPlanned(addEvening(rows, LOOSE, 7, TOKEN));
    expect(paired.rows[paired.keys.indexOf(LOOSE)]).toMatchObject({ pairToken: TOKEN });
    expect(paired.rows[paired.keys.indexOf('new:7')]).toMatchObject({ pairToken: TOKEN });
    const lone = sentAsPlanned(
      rows.map((row) => (row.key === LOOSE ? { ...row, pairToken: TOKEN2 } : row)),
    );
    expect(lone.rows[lone.keys.indexOf(LOOSE)]).toMatchObject({ pairToken: null });
  });
});

// §22 S14.5 (§22.9.1) — «يظهر لوحده زي الحركة»: on a day the branch never saved, the board's answer
// carries the standing crew projected onto it, and the draft starts from it — the same keys as a
// saved row's, no saved id, the colour as stored, no pair token (SC-2, SC-3).
describe('toAtmRows — the standing crew on an unsaved day (§22.9.1)', () => {
  const PV1 = 'v9000000000000000000b001'; // roster: a projected main row and evening row
  const PV2 = 'v9000000000000000000b002'; // roster, in the workshop: a projected main row, blank
  const PV3 = 'v9000000000000000000b003'; // off the roster, brought on: a «صباحي ومسائي» row
  const PV4 = 'v9000000000000000000b004'; // off the roster, brought on: a main and an evening row
  const SECTOR = 'z9000000000000000000b001';
  const projected = (
    vehicleId: string,
    over: Partial<NonNullable<AtmCrewBoardDto['projection']>['rows'][number]> = {},
  ): NonNullable<AtmCrewBoardDto['projection']>['rows'][number] => ({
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
  const unsaved = board({
    version: 0,
    vans: [
      van(PV1, 'ATM-T11'),
      van(PV2, 'ATM-T12'),
      van(PV3, 'ATM-T13', { onRoster: false, drivers: [] }),
      van(PV4, 'ATM-T14', { onRoster: false, drivers: [] }),
    ],
    vehiclelessRows: [],
    freeVans: [],
    workshopVehicleIds: [PV2],
    projection: {
      rows: [
        projected(PV1, { leaderEmployeeId: L1, sectorId: SECTOR, rowColour: 'teal' }),
        projected(PV1, { shift: 'evening', specialist1EmployeeId: S1, rowColour: 'sky' }),
        projected(PV2),
        projected(PV3, { shift: 'both', leaderEmployeeId: L2, specialist2EmployeeId: S2 }),
        projected(PV4, { specialist1EmployeeId: S3, plannedTime: '07:30' }),
        projected(PV4, { shift: 'evening', direction: 'منطقة تجريبية' }),
      ],
      leftOff: [],
    },
  });
  const rows = toAtmRows(unsaved);
  const without = (draft: readonly AtmPlanRow[], key: string): readonly AtmPlanRow[] =>
    discardAtmRow(draft, key);

  it('draws each projected row under its van’s keys: no saved id, the colour as stored, no token', () => {
    expect(rows.map((row) => row.key)).toEqual([
      `van:${PV1}`,
      `van:${PV1}:evening`,
      `van:${PV2}`,
      `van:${PV3}`,
      `van:${PV4}`,
      `van:${PV4}:evening`,
    ]);
    expect(rowOf(rows, `van:${PV1}`)).toMatchObject({
      crewId: null,
      shift: 'morning',
      sectorId: SECTOR,
      rowColour: 'teal',
      pairToken: null,
      onRoster: true,
      slots: { captain: [L1], specialist1: [], specialist2: [] },
    });
    expect(rowOf(rows, `van:${PV1}:evening`)).toMatchObject({
      crewId: null,
      shift: 'evening',
      rowColour: 'sky',
      pairToken: null,
      slots: { captain: [], specialist1: [S1], specialist2: [] },
    });
    expect(rowOf(rows, `van:${PV3}`)).toMatchObject({
      crewId: null,
      shift: 'both',
      onRoster: false,
      slots: { captain: [L2], specialist1: [], specialist2: [S2] },
    });
    expect(rowOf(rows, `van:${PV4}:evening`)).toMatchObject({
      crewId: null,
      direction: 'منطقة تجريبية',
    });
    expect(rows.every((row) => row.crewId === null && row.pairToken === null)).toBe(true);
  });

  it('an untouched projection counts no change, and rebases as any answer does', () => {
    expect(atmChangeCount(rows, rows)).toBe(0);
    expect(rebaseAtmDraft(rows, rows, toAtmRows(unsaved))).toEqual(toAtmRows(unsaved));
  });

  it('removing a projected row is a change: an off-roster van 1 (with its evening row 2), an evening row 1', () => {
    expect(atmChangeCount(without(rows, `van:${PV3}`), rows)).toBe(1);
    expect(atmChangeCount(without(rows, `van:${PV4}`), rows)).toBe(2);
    expect(atmChangeCount(without(rows, `van:${PV1}:evening`), rows)).toBe(1);
  });

  it('removing every projected row counts one a row, and sends no row', () => {
    const emptied = [
      `van:${PV1}:evening`,
      `van:${PV1}`,
      `van:${PV2}`,
      `van:${PV3}`,
      `van:${PV4}`,
    ].reduce(without, rows);
    // PV2's projected row is blank (its seats withdrawn by the workshop): nothing to remove.
    expect(atmChangeCount(emptied, rows)).toBe(5);
    expect(atmSentRows(emptied).rows).toEqual([]);
  });

  it('a saved day counts as before: a row without a saved id gone is no change', () => {
    const saved = toAtmRows(board());
    expect(atmChangeCount(discardAtmRow(saved, `van:${V3}`), saved)).toBe(1);
    expect(atmChangeCount(discardAtmRow(saved, `van:${V3}:evening`), saved)).toBe(1);
  });

  it('«حفظ» sends the projected rows without ids; a blank projected roster van’s main row is not sent', () => {
    const plan = toAtmPlan('2099-01-15', BRANCH, unsaved.version, unsaved.filedAs, rows);
    expect(plan.body.version).toBe(0);
    expect(plan.keys).toEqual([
      `van:${PV1}`,
      `van:${PV1}:evening`,
      `van:${PV3}`,
      `van:${PV4}`,
      `van:${PV4}:evening`,
    ]);
    for (const row of plan.body.rows) expect(row).not.toHaveProperty('id');
    expect(plan.body.rows[0]).toMatchObject({ vehicleId: PV1, rowColour: 'teal', pairToken: null });
    expect(atmCrewPlanIssues(plan.body.rows)).toEqual([]);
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

  it('a touched row keeps another desk’s pair (rev 5): its token taken while the planner left his as it was', () => {
    const LOOSE = 'loose:r9000000000000000000a009';
    const draft = patchAtmRow(base, LOOSE, { plannedTime: '09:15' });
    const next = toAtmRows(
      board({
        version: 5,
        vehiclelessRows: [
          saved('r9000000000000000000a009', { specialist1EmployeeId: S3, pairToken: TOKEN }),
          saved('r9000000000000000000a040', { shift: 'evening', pairToken: TOKEN }),
        ],
      }),
    );
    const mine = rebaseAtmDraft(draft, base, next);
    expect(rowOf(mine, LOOSE)).toMatchObject({ plannedTime: '09:15', pairToken: TOKEN });
    expect(atmPartnerOf(mine, rowOf(mine, LOOSE))?.key).toBe('loose:r9000000000000000000a040');
    const plan = toAtmPlan('2099-01-15', BRANCH, 5, [BRANCH], mine);
    expect(
      plan.body.rows.filter((row) => row.vehicleId === null).map((row) => row.pairToken),
    ).toEqual([TOKEN, TOKEN]);
    // A token the planner set himself stays his.
    const own = rebaseAtmDraft(addEvening(base, LOOSE, 7, TOKEN2), base, next);
    expect(rowOf(own, LOOSE).pairToken).toBe(TOKEN2);
  });
});

describe('atmPlanRefusal — every detail code, on its row and box', () => {
  const rows = toAtmRows(board());
  const sent = atmSentRows(rows);
  const name = (employeeId: string): string => `name:${employeeId}`;
  const vans = (vehicleId: string): string | null => (vehicleId === V2 ? 'ATM-T02' : null);
  const fail = (code: string, field: string, detailCode: string, message: string) =>
    new ApiError(code, 'refused', 422, [{ field, code: detailCode, message }]);

  it.each(['DUPLICATE_ROW_ID', 'VAN_SHIFT_TAKEN'])(
    'a CUSTOM detail carries the plan code %s in its message',
    (plan) => {
      const field = plan === 'DUPLICATE_ROW_ID' ? 'id' : 'shift';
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

  it('PAIR_TAKEN (rev 5) is said on its row, in the row’s box', () => {
    const refusal = atmPlanRefusal(
      fail(ErrorCodes.VALIDATION_FAILED, 'body.rows.4.pairToken', 'CUSTOM', 'PAIR_TAKEN'),
      sent,
      name,
      vans,
    );
    expect(refusal).toEqual({
      key: 'loose:r9000000000000000000a009',
      box: 'row',
      message: { key: 'atm.crew.refusal.plan.PAIR_TAKEN', vars: {} },
    });
    expect(translate('ar', 'atm.crew.refusal.plan.PAIR_TAKEN')).not.toBe(
      'atm.crew.refusal.plan.PAIR_TAKEN',
    );
  });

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

  it.each(['0000', '٠٠', '-', ''])(
    'a van whose Fleet code «%s» names nothing is named as the page names it — its plate — not by that code (second code review of §22)',
    (fleetCode) => {
      const byPlate = (vehicleId: string): string | null => (vehicleId === V2 ? 'ص ث 81' : null);
      const refusal = atmPlanRefusal(
        fail(
          ErrorCodes.ATM_CREW_VEHICLE_REFUSED,
          'body.rows.0.vehicleId',
          'OTHER_BRANCH',
          fleetCode,
        ),
        sent,
        name,
        byPlate,
      );
      expect(refusal).toMatchObject({
        key: `van:${V2}`,
        box: 'vehicle',
        message: { key: 'atm.crew.refusal.vehicle.OTHER_BRANCH', vars: { code: 'ص ث 81' } },
      });
      // The page cannot name it either: the server's word stands.
      expect(
        atmPlanRefusal(
          fail(ErrorCodes.ATM_CREW_VEHICLE_REFUSED, 'body.rows.0.vehicleId', 'NOT_ATM', fleetCode),
          sent,
          name,
          () => null,
        )?.message.vars,
      ).toEqual({ code: fleetCode });
    },
  );

  it('a van whose Fleet code names it keeps the server’s code', () => {
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_VEHICLE_REFUSED, 'body.rows.0.vehicleId', 'NOT_ATM', 'ATM-T92'),
        sent,
        name,
        vans,
      )?.message.vars,
    ).toEqual({ code: 'ATM-T92' });
  });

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

  // Third code review of §22 (2026-12-13): the board's TAKEN carries Fleet's code too (save step 9,
  // and step 10's E11000) or, when Fleet does not know the car, its id — named as REFUSED names it.
  it.each(['0000', '٠٠', '-', ''])(
    'a van another branch holds whose Fleet code «%s» names nothing is named as the page names it — its plate — not by that code (third code review of §22)',
    (fleetCode) => {
      const byPlate = (vehicleId: string): string | null => (vehicleId === V2 ? 'ص ث 81' : null);
      expect(
        atmPlanRefusal(
          fail(ErrorCodes.ATM_CREW_VEHICLE_TAKEN, 'body.rows.0.vehicleId', 'TAKEN', fleetCode),
          sent,
          name,
          byPlate,
        ),
      ).toEqual({
        key: `van:${V2}`,
        box: 'vehicle',
        message: { key: 'atm.crew.error.ATM_CREW_VEHICLE_TAKEN', vars: { code: 'ص ث 81' } },
      });
      // The page cannot name it either: the server's word stands.
      expect(
        atmPlanRefusal(
          fail(ErrorCodes.ATM_CREW_VEHICLE_TAKEN, 'body.rows.0.vehicleId', 'TAKEN', fleetCode),
          sent,
          name,
          () => null,
        )?.message.vars,
      ).toEqual({ code: fleetCode });
    },
  );

  it('a van another branch holds that Fleet does not know is named by the row’s van, not by the id (third code review of §22)', () => {
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_VEHICLE_TAKEN, 'body.rows.0.vehicleId', 'TAKEN', V2),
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
    for (const why of ['NOT_A_LINE', 'NOT_ACTIVE']) {
      expect(
        atmPlanRefusal(
          fail(ErrorCodes.ATM_CREW_DIRECTION_NOT_A_LINE, 'body.rows.1.direction', why, 'خط'),
          sent,
          name,
          vans,
        ),
      ).toMatchObject({
        box: 'direction',
        message: { key: `atm.crew.refusal.direction.${why}` },
      });
    }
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

  // §22 S14.6 (§22.7.4) — the standing page's save words its refusals with the same function: the
  // standing body's rows carry the board's field names, in the order `atmSentRows` sends them.
  it('the standing page: its stale code in its own words, a refusal on its row and box', () => {
    expect(
      atmPlanRefusal(new ApiError(ErrorCodes.ATM_STANDING_CREW_STALE, 'x', 409), sent, name, vans),
    ).toEqual({
      key: null,
      box: null,
      message: { key: 'atm.crew.error.ATM_STANDING_CREW_STALE', vars: {} },
    });
    const standingSent = atmSentRows(toAtmRows(board()).filter((row) => row.vehicleId !== null));
    expect(
      atmPlanRefusal(
        fail(ErrorCodes.ATM_CREW_PERSON_REFUSED, 'body.rows.1.leaderEmployeeId', 'NO_ROLE', L2),
        standingSent,
        name,
        vans,
      ),
    ).toMatchObject({
      key: standingSent.keys[1],
      box: 'captain',
      employeeId: L2,
      message: { key: 'atm.crew.refusal.person.NO_ROLE', vars: { name: `name:${L2}` } },
    });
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
  // fitting «القائد» alone; his tone and word are P9's.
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
