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
  addOtherShift,
  addableShift,
  atmCardHalves,
  atmChangeCount,
  atmCrewMember,
  atmIsBlank,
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
  citRoleOf,
  discardAtmRow,
  freeAtm,
  giveAtmVan,
  isRemovableAtmRow,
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
/** The saved row without a van. */
const LOOSE_ROW = 'loose:r9000000000000000000a009';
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
  nickname: null,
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
  notInCrew: 0,
  sectors: [],
  directions: [],
  shiftTypes: [],
  projection: null,
  release: { time: null, dayBefore: true, dueAt: null, releasedAt: null },
  ...over,
});

const rowOf = (rows: readonly AtmPlanRow[], key: string): AtmPlanRow => {
  const row = rows.find((candidate) => candidate.key === key);
  if (row === undefined) throw new Error(`no row ${key}`);
  return row;
};

describe('toAtmRows / orderAtmRows — keys and the drawn order (DA-3)', () => {
  it('draws every van’s main row, then its evening row — an evening row alone, that row alone; the rows without a van last', () => {
    const rows = toAtmRows(board());
    expect(rows.map((row) => row.key)).toEqual([
      `van:${V1}`,
      `van:${V2}`,
      `van:${V6}`,
      `van:${V6}:evening`,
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

  // The owner, 2026-12-23: «لما اجدد العربيه بيجيب توقيتتين بس ف انا عاوز اجيب ال3 توقيتات عادى».
  it('a van whose evening row alone is saved draws no «صباحي» row — on the roster and off it, and on a projected day', () => {
    const night = saved('r9000000000000000000a051', { vehicleId: V1, shift: 'evening' });
    const rows = toAtmRows(board({ vans: [van(V1, 'ATM-T01', { evening: night })] }));
    expect(rows.filter((row) => row.vehicleId === V1).map((row) => row.key)).toEqual([
      `van:${V1}:evening`,
    ]);
    expect(isTiedEvening(rows, rowOf(rows, `van:${V1}:evening`))).toBe(false);
    const projectedDay = toAtmRows(
      board({
        version: 0,
        vans: [van(V1, 'ATM-T01'), van(V2, 'ATM-T02')],
        vehiclelessRows: [],
        projection: {
          rows: [
            {
              vehicleId: V1,
              shift: 'evening',
              sectorId: null,
              direction: null,
              plannedTime: null,
              shiftTypeId: null,
              rowColour: null,
              leaderEmployeeId: L1,
              specialist1EmployeeId: null,
              specialist2EmployeeId: null,
            },
          ],
          leftOff: [],
        },
      }),
    );
    expect(projectedDay.map((row) => [row.key, row.shift, row.crewId])).toEqual([
      [`van:${V1}:evening`, 'evening', null],
      [`van:${V2}`, 'morning', null],
    ]);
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

  it('a van’s row takes any of the three, and back — on the roster and off it (2026-12-23)', () => {
    const through = (from: readonly AtmPlanRow[], key: string): void => {
      let now = from;
      for (const shift of ['both', 'evening', 'morning', 'evening', 'both', 'morning'] as const) {
        const next = setShift(now, key, shift);
        if (isShiftRefusal(next)) throw new Error(`refused: ${key} ${shift}`);
        expect(rowOf(next, key).shift).toBe(shift);
        now = next;
      }
    };
    through(rows, `van:${V1}`);
    // V3: off the roster, its evening row alone.
    through(rows, `van:${V3}:evening`);
  });

  it('a saved van’s row switched to «مسائي» is sent under its own id, and counts one change', () => {
    const next = setShift(discardAtmRow(rows, `van:${V6}:evening`), `van:${V6}`, 'evening');
    if (isShiftRefusal(next)) throw new Error('its evening row is gone');
    const plan = toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], next);
    expect(plan.body.rows.filter((row) => row.vehicleId === V6)).toEqual([
      expect.objectContaining({
        id: 'r9000000000000000000a006',
        shift: 'evening',
        leaderEmployeeId: L2,
      }),
    ]);
    // The row switched, and the evening row taken off for it.
    expect(atmChangeCount(next, rows)).toBe(2);
  });

  it('refuses «مسائي» and «صباحي ومسائي» while the van has an evening row', () => {
    expect(setShift(rows, `van:${V6}`, 'both')).toEqual({ refused: 'eveningExists' });
    expect(setShift(rows, `van:${V6}`, 'evening')).toEqual({ refused: 'eveningExists' });
  });

  it('refuses a switch that seats a person twice in one shift, naming him', () => {
    const seated = placeAtm(rows, `van:${V1}`, 'specialist1', S2, null);
    expect(setShift(seated, `van:${V1}`, 'both')).toEqual({
      refused: 'personClash',
      employeeId: S2,
    });
  });

  it('two main rows of one van, as two desks may leave them: the other shift is refused in the van’s words', () => {
    const second = { ...vehiclelessAtmRow(4), vehicleId: V1, onRoster: true, isAtmVan: true };
    const two = [...rows, { ...second, plannedTime: '08:00' }];
    expect(setShift(two, `van:${V1}`, 'both')).toEqual({ refused: 'vanShiftTaken' });
    const one = setShift(two, `van:${V1}`, 'evening');
    expect(isShiftRefusal(one) ? one : rowOf(one, `van:${V1}`).shift).toBe('evening');
  });

  it('an evening row under its main row has no switch', () => {
    expect(setShift(rows, `van:${V6}:evening`, 'morning')).toBe(rows);
    expect(setShift(rows, `van:${V6}:evening`, 'both')).toBe(rows);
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

  /** V3, off the roster, with its morning row too (`new:3`, by «+»). */
  const twoOff = addOtherShift(rows, `van:${V3}:evening`, 3, TOKEN);

  it('empties a roster van’s only row back to a blank «صباحي» row, whatever its shift', () => {
    const both = discardAtmRow(rows, `van:${V2}`);
    expect(rowOf(both, `van:${V2}`)).toMatchObject({
      shift: 'morning',
      crewId: 'r9000000000000000000a002',
      slots: { captain: [], specialist1: [], specialist2: [] },
    });
    const night = discardAtmRow(discardAtmRow(rows, `van:${V6}`), `van:${V6}:evening`);
    expect(night.filter((row) => row.vehicleId === V6)).toEqual([
      expect.objectContaining({
        shift: 'morning',
        slots: { captain: [], specialist1: [], specialist2: [] },
      }),
    ]);
    // Its saved rows go with the save.
    expect(
      toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], night).body.rows.some(
        (row) => row.vehicleId === V6,
      ),
    ).toBe(false);
    expect(atmChangeCount(night, rows)).toBe(2);
  });

  it('takes one of a roster van’s two rows off: the evening row alone is «مسائي» only (2026-12-23)', () => {
    const next = discardAtmRow(rows, `van:${V6}`);
    expect(next.filter((row) => row.vehicleId === V6).map((row) => row.key)).toEqual([
      `van:${V6}:evening`,
    ]);
    expect(isRemovableAtmRow(rows, rowOf(rows, `van:${V6}`))).toBe(true);
    expect(isRemovableAtmRow(next, rowOf(next, `van:${V6}:evening`))).toBe(false);
  });

  it('deletes an off-roster van’s main row with its evening row, in one step', () => {
    expect(twoOff.filter((row) => row.vehicleId === V3)).toHaveLength(2);
    expect(discardAtmRow(twoOff, 'new:3').some((row) => row.vehicleId === V3)).toBe(false);
  });

  it('deletes an evening row (its main row stays) and a row without a van', () => {
    const next = discardAtmRow(rows, `van:${V6}:evening`);
    expect(next.map((row) => row.key)).not.toContain(`van:${V6}:evening`);
    expect(next.map((row) => row.key)).toContain(`van:${V6}`);
    expect(
      discardAtmRow(rows, 'loose:r9000000000000000000a009').map((row) => row.key),
    ).not.toContain('loose:r9000000000000000000a009');
  });

  it('an off-roster van’s evening row alone goes, and the van with it — nothing new is saved', () => {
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
    expect(given.filter((row) => row.vehicleId === V4).map((row) => row.key)).toEqual(['new:1']);
    const binned = discardAtmRow(given, 'new:1');
    expect(binned.some((row) => row.vehicleId === V4)).toBe(false);
    expect(atmChangeCount(binned, rows)).toBe(0);
    expect(
      toAtmPlan('2099-01-15', BRANCH, 4, [BRANCH], binned).body.rows.some(
        (row) => row.vehicleId === V4,
      ),
    ).toBe(false);
  });

  it('an evening row’s bin keeps its van’s main row', () => {
    // V6 (roster) keeps its saved main row; an off-roster van's stays too.
    expect(discardAtmRow(rows, `van:${V6}:evening`).map((row) => row.key)).toContain(`van:${V6}`);
    const offRoster = rows.map((row) => (row.vehicleId === V6 ? { ...row, onRoster: false } : row));
    expect(discardAtmRow(offRoster, `van:${V6}:evening`).map((row) => row.key)).toContain(
      `van:${V6}`,
    );
    expect(discardAtmRow(twoOff, `van:${V3}:evening`).map((row) => row.key)).toContain('new:3');
  });
});

describe('addableShift / addOtherShift — «+» (DA-9)', () => {
  const rows = toAtmRows(board());

  it('shows on a «صباحي» row with no evening row — a van’s, and (rev 5) one without a van; not on «صباحي ومسائي», nor twice', () => {
    expect(addableShift(rows, rowOf(rows, `van:${V1}`))).toBe('evening');
    expect(addableShift(rows, rowOf(rows, `van:${V2}`))).toBeNull();
    expect(addableShift(rows, rowOf(rows, `van:${V6}`))).toBeNull();
    // Rev 5 — «لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه».
    expect(addableShift(rows, rowOf(rows, 'loose:r9000000000000000000a009'))).toBe('evening');
  });

  it('never on a van the save takes for no new seat: no longer ATM, or off the roster in the workshop (DA-14)', () => {
    const v1 = rowOf(rows, `van:${V1}`);
    expect(addableShift(rows, { ...v1, isAtmVan: false })).toBeNull();
    const offRoster = { ...v1, onRoster: false };
    expect(addableShift(rows, offRoster, new Set([V1]))).toBeNull();
    expect(addableShift(rows, offRoster, new Set([V5]))).toBe('evening');
    // On the roster, the workshop does not refuse (the CIT rule).
    expect(addableShift(rows, v1, new Set([V1]))).toBe('evening');
  });

  it('adds a blank «مسائي» row of the same van right after it, its facts copied', () => {
    const next = addOtherShift(rows, `van:${V1}`, 3, TOKEN);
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
    expect(addOtherShift(next, `van:${V1}`, 4, TOKEN)).toBe(next);
  });

  it('on a van’s lone «مسائي» row it adds the blank «صباحي» row right above it (2026-12-23)', () => {
    // V1's own row switched to «مسائي»; V3's evening row, the only one saved.
    const night = setShift(rows, `van:${V1}`, 'evening');
    if (isShiftRefusal(night)) throw new Error('V1 has no other row');
    for (const [from, key, vehicleId] of [
      [night, `van:${V1}`, V1],
      [rows, `van:${V3}:evening`, V3],
    ] as const) {
      expect(addableShift(from, rowOf(from, key)), key).toBe('morning');
      const next = addOtherShift(from, key, 5, TOKEN);
      const keys = next.map((row) => row.key);
      expect(keys[keys.indexOf(key) - 1]).toBe('new:5');
      expect(rowOf(next, 'new:5')).toMatchObject({
        vehicleId,
        shift: 'morning',
        crewId: null,
        pairToken: null,
      });
      expect(atmPartnerOf(next, rowOf(next, key))?.key).toBe('new:5');
      // Both its shifts there: no third row, and the evening row is held again.
      expect(addableShift(next, rowOf(next, key))).toBeNull();
      expect(setShift(next, key, 'morning')).toBe(next);
      // Blank, it is no change of its own: only the van's evening row is the plan.
      expect(atmChangeCount(next, rows)).toBe(atmChangeCount(from, rows));
    }
    expect(addableShift(night, { ...rowOf(night, `van:${V1}`), isAtmVan: false })).toBeNull();
    // A lone «مسائي» row without a van has none, as before.
    const loose = setShift(rows, 'loose:r9000000000000000000a009', 'evening') as AtmPlanRow[];
    expect(addableShift(loose, rowOf(loose, 'loose:r9000000000000000000a009'))).toBeNull();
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
    // V3 is held for its evening only: the row takes it where it stands, its main row.
    expect(choices.map((choice) => [choice.vehicleId, choice.group, choice.vanKey])).toEqual([
      [V1, 'roster', `van:${V1}`],
      [V3, 'other', null],
      [V4, 'other', null],
      [V5, 'other', null],
    ]);
    expect(choices.find((choice) => choice.vehicleId === V5)?.pickable).toBe(false);
  });

  it('an evening row: the vans whose evening slot is free — never one with «صباحي ومسائي»', () => {
    const choices = atmVanChoices(rows, original, free, 'new:2', shop);
    // V1's blank row is merged into, as by a morning row (2026-12-23).
    expect(choices.map((choice) => [choice.vehicleId, choice.vanKey])).toEqual([
      [V1, `van:${V1}`],
      [V4, null],
      [V5, null],
    ]);
  });

  it('a roster van planned «مسائي» only is offered to a morning row, never to «صباحي ومسائي» (2026-12-23)', () => {
    const night = discardAtmRow(rows, `van:${V6}`);
    const ofV6 = (from: readonly AtmPlanRow[], key: string) =>
      atmVanChoices(from, original, free, key, shop).find((choice) => choice.vehicleId === V6);
    expect(ofV6(night, 'new:1')).toMatchObject({ group: 'roster', vanKey: null, pickable: true });
    expect(ofV6(night, 'new:2')).toBeUndefined();
    const both = setShift(night, 'new:1', 'both') as AtmPlanRow[];
    expect(ofV6(both, 'new:1')).toBeUndefined();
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

  // The owner's own path, 2026-12-23: a row without a van, «مسائي» on it, then the van — «لما اجدد
  // العربيه بيجيب توقيتتين بس».
  it('an evening row gives the van its shift — merged into the roster van’s blank row, or on a free van alone — and every shift stays open', () => {
    const evening = base.map((row) =>
      row.key === 'new:1' ? { ...row, shift: 'evening' as const } : row,
    );
    const onRoster = pick(evening, 'new:1', V1);
    expect(onRoster.some((row) => row.key === 'new:1')).toBe(false);
    expect(onRoster.filter((row) => row.vehicleId === V1)).toEqual([
      expect.objectContaining({
        key: `van:${V1}`,
        shift: 'evening',
        slots: { captain: [L2], specialist1: [], specialist2: [] },
      }),
    ]);
    const onFree = pick(evening, 'new:1', V4);
    expect(onFree.filter((row) => row.vehicleId === V4).map((row) => row.key)).toEqual(['new:1']);
    for (const [given, key] of [
      [onRoster, `van:${V1}`],
      [onFree, 'new:1'],
    ] as const) {
      for (const shift of ['morning', 'both'] as const) {
        const next = setShift(freeAtm(given, L2), key, shift);
        expect(isShiftRefusal(next) ? next : rowOf(next, key).shift, `${key} ${shift}`).toBe(shift);
      }
    }
  });

  it('beside the van’s other row: a morning row given a van planned «مسائي» only stands directly above it, an evening row under its main row', () => {
    const night = discardAtmRow(base, `van:${V6}`);
    const morning = pick(night, 'new:1', V6);
    const keys = morning.map((row) => row.key);
    expect(keys[keys.indexOf(`van:${V6}:evening`) - 1]).toBe('new:1');
    expect(rowOf(morning, 'new:1')).toMatchObject({ vehicleId: V6, onRoster: true });
    // Refused by the save, «إزالة السيارة» gives the row back without it; the van keeps its evening.
    const back = atmReleaseVan(morning, original, 'new:1');
    expect(rowOf(back, 'new:1').vehicleId).toBeNull();
    expect(back.filter((row) => row.vehicleId === V6).map((row) => row.key)).toEqual([
      `van:${V6}:evening`,
    ]);

    const day = discardAtmRow(base, `van:${V6}:evening`).map((row) =>
      row.key === 'new:1' ? { ...row, shift: 'evening' as const } : row,
    );
    const drawn = orderAtmRows(pick(day, 'new:1', V6)).map((row) => row.key);
    expect(drawn[drawn.indexOf(`van:${V6}`) + 1]).toBe('new:1');
  });

  it('«إزالة السيارة» off a listed van’s last row leaves the van its blank row, still offered', () => {
    // V1's own row binned beside the evening row «+» added; another branch then holds V1's evening.
    const server = toAtmRows(
      board({
        vans: [
          van(V1, 'ATM-T01', {
            main: saved('r9000000000000000000a071', { vehicleId: V1, leaderEmployeeId: L1 }),
          }),
        ],
        vehiclelessRows: [],
      }),
    );
    const evening = discardAtmRow(addOtherShift(server, `van:${V1}`, 1, TOKEN), `van:${V1}`);
    expect(evening.map((row) => row.key)).toEqual(['new:1']);
    const released = atmReleaseVan(evening, server, 'new:1');
    expect(released.map((row) => [row.key, row.vehicleId, row.shift])).toEqual([
      [`van:${V1}`, V1, 'morning'],
      ['new:1', null, 'evening'],
    ]);
    expect(atmVanChoices(released, server, [], 'new:1').map((choice) => choice.vehicleId)).toEqual([
      V1,
    ]);
    // The saved row the bin took off still goes with the save.
    expect(atmChangeCount(released, server)).toBe(1);
  });

  it('a slot taken meanwhile leaves the rows as they were', () => {
    const evening = base.map((row) =>
      row.key === 'new:1' ? { ...row, shift: 'evening' as const } : row,
    );
    const choice = atmVanChoices(evening, original, board().freeVans, 'new:1').find(
      (candidate) => candidate.vehicleId === V1,
    );
    if (choice === undefined) throw new Error('V1 not offered');
    // The blank row it would merge into was filled, or its evening row added, since the list opened.
    const filled = patchAtmRow(evening, `van:${V1}`, { plannedTime: '06:30' });
    expect(giveAtmVan(filled, 'new:1', choice)).toBe(filled);
    const added = addOtherShift(evening, `van:${V1}`, 9, TOKEN);
    expect(giveAtmVan(added, 'new:1', choice)).toBe(added);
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
  const paired = addOtherShift(rows, LOOSE, 7, TOKEN);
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
    expect(addableShift(paired, rowOf(paired, LOOSE))).toBeNull();
    expect(addOtherShift(paired, LOOSE, 8, TOKEN2)).toBe(paired);
    // Only on «صباحي»: not on a row without a van in «مسائي» or «صباحي ومسائي».
    for (const shift of ['evening', 'both'] as const) {
      const other = { ...vehiclelessAtmRow(9), shift };
      expect(addableShift([...rows, other], other)).toBeNull();
    }
  });

  it('a token no other row answers ties nothing: «+» offered, a fresh token for both', () => {
    const lone = rows.map((row) => (row.key === LOOSE ? { ...row, pairToken: TOKEN2 } : row));
    expect(atmPartnerOf(lone, rowOf(lone, LOOSE))).toBeNull();
    expect(addableShift(lone, rowOf(lone, LOOSE))).toBe('evening');
    const next = addOtherShift(lone, LOOSE, 7, TOKEN);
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

  it('is held as a van’s two rows: the «مسائي» row has no switch, the «صباحي» row’s two others held', () => {
    expect(setShift(paired, 'new:7', 'morning')).toBe(paired);
    expect(setShift(paired, 'new:7', 'both')).toBe(paired);
    expect(setShift(paired, LOOSE, 'evening')).toEqual({ refused: 'eveningExists' });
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
    const withEvening = addOtherShift(inPlace, LOOSE, 8, TOKEN);
    const released = atmReleaseVan(withEvening, original, LOOSE);
    expect(rowOf(released, 'new:8')).toMatchObject({ vehicleId: null, pairToken: TOKEN });
    expect(rowOf(released, LOOSE)).toMatchObject({ vehicleId: null, pairToken: TOKEN });
    // «+» on a van's own row holds no token: its two rows are the van's.
    const ownEvening = addOtherShift(rows, `van:${V1}`, 9, TOKEN2);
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
    // One row each: V1, V2, and V3 with its evening row alone.
    expect(halves.has(`van:${V3}:evening`)).toBe(false);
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
      ...addOtherShift(rows, `van:${V1}`, 1, TOKEN),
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

  it('counts a saved row whose id went onto a row «+» added, once that row is emptied: the save deletes it', () => {
    // «+» on V3's lone evening row, the saved row without a van given V3, then its person taken off.
    const rosterV3 = rows.map((row) => (row.vehicleId === V3 ? { ...row, onRoster: true } : row));
    const added = addOtherShift(rosterV3, `van:${V3}:evening`, 1, TOKEN);
    const choice = atmVanChoices(added, rosterV3, [], LOOSE_ROW).find(
      (one) => one.vehicleId === V3,
    );
    if (choice === undefined) throw new Error('V3 is offered');
    const merged = giveAtmVan(added, LOOSE_ROW, choice);
    expect(rowOf(merged, 'new:1').crewId).toBe('r9000000000000000000a009');
    const emptied = freeAtm(merged, S3);
    expect(atmSentRows(emptied).rows.some((row) => row.id === 'r9000000000000000000a009')).toBe(
      false,
    );
    expect(atmChangeCount(emptied, rosterV3)).toBe(1);
  });

  it('«حفظ (n)» counts the rows that differ and the saved rows gone', () => {
    expect(atmChangeCount(rows, rows)).toBe(0);
    expect(atmChangeCount([...rows, vehiclelessAtmRow(9)], rows)).toBe(0);
    expect(atmChangeCount(addOtherShift(rows, `van:${V1}`, 1, TOKEN), rows)).toBe(1);
    expect(atmChangeCount(discardAtmRow(rows, `van:${V3}:evening`), rows)).toBe(1);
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
    const sent = sentAsPlanned(addOtherShift(rows, `van:${V1}`, 1, TOKEN));
    expect(sent.rows[sent.keys.indexOf('new:1')]).toMatchObject({
      vehicleId: V1,
      shift: 'evening',
      pairToken: null,
    });
  });

  it('a day with a van-less pair — its token sent while the pair is whole; a lone token as none', () => {
    const paired = sentAsPlanned(addOtherShift(rows, LOOSE, 7, TOKEN));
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
    const own = rebaseAtmDraft(addOtherShift(base, LOOSE, 7, TOKEN2), base, next);
    expect(rowOf(own, LOOSE).pairToken).toBe(TOKEN2);
  });
});

// 2026-12-23 — a van's row takes either of the van's slots, so its key alone no longer says which row
// it is under another desk's answer. A save sends the whole day: a row of the other desk's left out of
// the draft, or written over, would be deleted unseen.
describe('rebaseAtmDraft — a van’s row that changed its slot, here or on another desk', () => {
  const VAN = 'v9000000000000000000a020';
  const X = 'r9000000000000000000a061';
  const Y = 'r9000000000000000000a062';
  const Z = 'r9000000000000000000a063';
  const day = (over: { main?: AtmCrewRowDto; evening?: AtmCrewRowDto; onRoster?: boolean } = {}) =>
    toAtmRows(
      board({
        vans: [
          van(V1, 'ATM-T01'),
          van(VAN, 'ATM-T20', {
            onRoster: over.onRoster ?? true,
            main: over.main ?? null,
            evening: over.evening ?? null,
          }),
        ],
        vehiclelessRows: [],
      }),
    );
  const morning = (id: string, over: Partial<AtmCrewRowDto> = {}): AtmCrewRowDto =>
    saved(id, { vehicleId: VAN, ...over });
  const night = (id: string, over: Partial<AtmCrewRowDto> = {}): AtmCrewRowDto =>
    saved(id, { vehicleId: VAN, shift: 'evening', ...over });
  const slotsOf = (leader: string) => ({ captain: [leader], specialist1: [], specialist2: [] });
  const switched = (
    rows: readonly AtmPlanRow[],
    key: string,
    shift: 'morning' | 'evening' | 'both',
  ): readonly AtmPlanRow[] => {
    const next = setShift(rows, key, shift);
    if (isShiftRefusal(next)) throw new Error(`refused: ${next.refused}`);
    return next;
  };
  /** The van's rows, as «حفظ» would send them. */
  const sentOf = (rows: readonly AtmPlanRow[]) =>
    atmSentRows(rows)
      .rows.filter((row) => row.vehicleId === VAN)
      .map((row) => [row.id ?? null, row.shift, row.leaderEmployeeId]);
  const OWN = `van:${VAN}`;

  it('a blank row switched to «مسائي» here, the van’s morning saved by another desk: both stay, neither over the other', () => {
    const base = day();
    const draft = placeAtm(switched(base, OWN, 'evening'), OWN, 'captain', L2);
    const next = day({ main: morning(X, { leaderEmployeeId: L1 }) });
    const mine = rebaseAtmDraft(draft, base, next);
    expect(sentOf(mine)).toEqual([
      [X, 'morning', L1],
      [null, 'evening', L2],
    ]);
    expect(atmCrewPlanIssues(atmSentRows(mine).rows)).toEqual([]);
    expect(atmChangeCount(mine, next)).toBe(1);
  });

  it('both desks switched the same saved row: one row, this desk’s words on it, its id kept', () => {
    const base = day({ main: morning(X, { leaderEmployeeId: L1 }) });
    const draft = patchAtmRow(switched(base, OWN, 'evening'), OWN, { plannedTime: '18:00' });
    const next = day({ evening: night(X, { leaderEmployeeId: L1 }) });
    const mine = rebaseAtmDraft(draft, base, next);
    expect(sentOf(mine)).toEqual([[X, 'evening', L1]]);
    expect(mine.filter((row) => row.vehicleId === VAN)).toHaveLength(1);
    expect(atmChangeCount(mine, next)).toBe(1);
    // The switch alone on both desks: nothing left to save.
    expect(atmChangeCount(rebaseAtmDraft(switched(base, OWN, 'evening'), base, next), next)).toBe(
      0,
    );
  });

  it('another desk switched the row and put a new crew in its old shift: that crew is drawn, never deleted unseen', () => {
    const base = day({ main: morning(X, { leaderEmployeeId: L1 }) });
    const draft = patchAtmRow(base, OWN, { plannedTime: '06:30' });
    const next = day({
      main: morning(Z, { leaderEmployeeId: L2 }),
      evening: night(X, { leaderEmployeeId: L1 }),
    });
    const mine = rebaseAtmDraft(draft, base, next);
    expect(sentOf(mine).map(([id]) => id)).toEqual(expect.arrayContaining([X, Z]));
    // This desk's row is still «صباحي»: two rows of one shift, said before the save.
    expect(atmCrewPlanIssues(atmSentRows(mine).rows).map((issue) => issue.code)).toContain(
      'VAN_SHIFT_TAKEN',
    );
  });

  it('a row this desk took off, the van’s other crew saved since by another desk: it arrives', () => {
    // «+», then the bin on the blank main row: the evening row alone is left.
    const base = day();
    const draft = discardAtmRow(addOtherShift(base, OWN, 1, TOKEN), OWN);
    expect(draft.filter((row) => row.vehicleId === VAN).map((row) => row.key)).toEqual(['new:1']);
    const mine = rebaseAtmDraft(draft, base, day({ main: morning(X, { leaderEmployeeId: L1 }) }));
    expect(sentOf(mine)).toEqual([
      [X, 'morning', L1],
      [null, 'evening', null],
    ]);
  });

  it('a row changed here whose saved row another desk took off, its evening row left: a new row, beside it', () => {
    const base = day({ main: morning(X), evening: night(Y) });
    const draft = placeAtm(base, OWN, 'captain', L2);
    const mine = rebaseAtmDraft(draft, base, day({ evening: night(Y) }));
    // Sent with the id of a row that is gone, every save after would be refused.
    expect(sentOf(mine)).toEqual([
      [null, 'morning', L2],
      [Y, 'evening', null],
    ]);
    const keys = mine.map((row) => row.key);
    expect(keys.indexOf(OWN)).toBe(keys.indexOf(`${OWN}:evening`) - 1);
  });

  it('each desk took one of a roster van’s two rows off: the van stays on the board, blank', () => {
    const main = morning(X, { leaderEmployeeId: L1 });
    const base = day({ main, evening: night(Y) });
    const next = day({ main });
    const mine = rebaseAtmDraft(discardAtmRow(base, OWN), base, next);
    expect(mine.filter((row) => row.vehicleId === VAN)).toHaveLength(1);
    expect(sentOf(mine)).toEqual([]);
    expect(atmChangeCount(mine, next)).toBe(1);
  });

  it('this desk’s own save: the draft is the answer over the rows from before it, and stays the answer', () => {
    // The body takes the answer as the draft while its read still holds the rows before the save.
    const before = day({ main: morning(X, { leaderEmployeeId: L1 }) });
    const answer = day({ evening: night(X, { leaderEmployeeId: L1 }) });
    expect(rebaseAtmDraft(answer, before, answer)).toEqual(answer);
    expect(rebaseAtmDraft(before, answer, before)).toEqual(before);
    // An edit made on it since is that row's, in its place.
    const edited = patchAtmRow(answer, `${OWN}:evening`, { plannedTime: '18:15' });
    expect(rebaseAtmDraft(edited, before, answer)).toEqual(edited);
  });

  it('a van that left the page and came back while its shift is switched here is one row, this desk’s', () => {
    const base = day({ main: morning(X, { leaderEmployeeId: L1 }) });
    const gone = base.filter((row) => row.vehicleId !== VAN);
    const away = rebaseAtmDraft(switched(base, OWN, 'evening'), base, gone);
    const back = rebaseAtmDraft(away, gone, base);
    expect(sentOf(back)).toEqual([[X, 'evening', L1]]);
  });

  it('on a day never saved, a van another desk switched and saved is followed by its content', () => {
    const shown = day({ main: morning(X, { leaderEmployeeId: L1 }) }).map((row) => ({
      ...row,
      crewId: null,
    }));
    const next = day({ evening: night(Y, { leaderEmployeeId: L1 }) });
    // A time typed here; the shift switched there: one row, never the crew on both shifts.
    const typed = rebaseAtmDraft(patchAtmRow(shown, OWN, { plannedTime: '07:30' }), shown, next);
    expect(typed.filter((row) => row.vehicleId === VAN)).toEqual([
      expect.objectContaining({ crewId: Y, plannedTime: '07:30', slots: slotsOf(L1) }),
    ]);
    // Switched on both desks: nothing left to save.
    const both = rebaseAtmDraft(switched(shown, OWN, 'evening'), shown, next);
    expect(sentOf(both)).toEqual([[Y, 'evening', L1]]);
    expect(atmChangeCount(both, next)).toBe(0);
  });

  it('what both desks did alike is one row: a van emptied on each, an evening row added on each', () => {
    const base = day({ evening: night(Y, { leaderEmployeeId: L2 }) });
    const emptied = rebaseAtmDraft(discardAtmRow(base, `${OWN}:evening`), base, day());
    expect(emptied.filter((row) => row.vehicleId === VAN)).toHaveLength(1);
    expect(atmChangeCount(emptied, day())).toBe(0);

    const blank = day();
    const added = placeAtm(addOtherShift(blank, OWN, 1, TOKEN), 'new:1', 'captain', L2);
    const same = day({ evening: night(Y, { leaderEmployeeId: L2 }) });
    expect(sentOf(rebaseAtmDraft(added, blank, same))).toEqual([[Y, 'evening', L2]]);
    // Not alike: both are drawn, and the clash is said.
    const other = day({ evening: night(Y, { leaderEmployeeId: L1 }) });
    expect(sentOf(rebaseAtmDraft(added, blank, other)).map(([, , leader]) => leader)).toEqual(
      expect.arrayContaining([L1, L2]),
    );
  });

  it('a van held by a row added here alone keeps its place under another desk’s save', () => {
    const base = [...day(), ...toAtmRows(board()).filter((row) => row.vehicleId === null)];
    const draft = discardAtmRow(addOtherShift(base, `van:${V1}`, 1, TOKEN), `van:${V1}`);
    expect(draft.map((row) => row.key)).toEqual(['new:1', OWN, LOOSE_ROW]);
    const next = base.map((row) => (row.key === OWN ? { ...row, plannedTime: '06:45' } : row));
    expect(rebaseAtmDraft(draft, base, next).map((row) => row.key)).toEqual([
      'new:1',
      OWN,
      LOOSE_ROW,
    ]);
  });

  /**
   * Two desks at work at random (a fixed seed): whatever each did to one van, the draft after the
   * other's save holds every row the other desk made, no saved id twice, no key twice, and the van.
   */
  it('at random: no row of another desk lost, no id or key twice, the van always drawn', () => {
    let seed = 20261223;
    const roll = (n: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const step = (rows: readonly AtmPlanRow[], n: number, own: string): readonly AtmPlanRow[] => {
      const vans = rows.filter((row) => row.vehicleId === VAN);
      const row = vans[roll(vans.length)];
      if (row === undefined) return rows;
      switch (roll(4)) {
        case 0: {
          const next = setShift(rows, row.key, (['morning', 'evening', 'both'] as const)[roll(3)]!);
          return isShiftRefusal(next) ? rows : next;
        }
        case 1:
          return discardAtmRow(rows, row.key);
        case 2:
          return addOtherShift(rows, row.key, n, TOKEN);
        default:
          return patchAtmRow(rows, row.key, { direction: `${own} ${n}` });
      }
    };
    let id = 0;
    /** What the other desk's save leaves on the server: its rows, the new ones given ids. */
    const answered = (rows: readonly AtmPlanRow[]): readonly AtmPlanRow[] => {
      const slot: { main?: AtmCrewRowDto; evening?: AtmCrewRowDto } = {};
      for (const row of atmSentRows(rows).rows) {
        if (row.vehicleId !== VAN) continue;
        id += 1;
        slot[row.shift === 'evening' ? 'evening' : 'main'] = saved(row.id ?? `n${id}`, {
          vehicleId: VAN,
          shift: row.shift,
          direction: row.direction,
        });
      }
      return day(slot);
    };
    let n = 0;
    for (let run = 0; run < 4000; run += 1) {
      let base: readonly AtmPlanRow[] = day(
        [
          {},
          { main: morning('s1') },
          { evening: night('s2') },
          { main: morning('s1'), evening: night('s2') },
        ][roll(4)],
      );
      let mine = base;
      for (let round = 0; round < 3; round += 1) {
        for (let k = roll(4); k > 0; k -= 1) mine = step(mine, (n += 1), 'هنا');
        let theirs = base;
        for (let k = roll(4); k > 0; k -= 1) theirs = step(theirs, (n += 1), 'هناك');
        if (atmCrewPlanIssues(atmSentRows(theirs).rows).length > 0) break;
        const next = answered(theirs);
        const known = new Set(base.map((row) => row.crewId));
        const typed = mine.filter((row) => row.direction?.startsWith('هنا ') === true);
        const typedBefore = new Set(base.map((row) => row.direction));
        mine = rebaseAtmDraft(mine, base, next);
        const said = `run ${run}, round ${round}`;
        const ids = mine.flatMap((row) => (row.crewId === null ? [] : [row.crewId]));
        expect(new Set(ids).size, `${said}: an id twice`).toBe(ids.length);
        expect(new Set(mine.map((row) => row.key)).size, `${said}: a key twice`).toBe(mine.length);
        expect(
          mine.some((row) => row.vehicleId === VAN),
          `${said}: the van gone`,
        ).toBe(true);
        for (const row of next) {
          if (row.crewId === null || known.has(row.crewId)) continue;
          expect(ids, `${said}: another desk’s row lost`).toContain(row.crewId);
        }
        const live = new Set(next.map((row) => row.crewId));
        expect(
          ids.filter((one) => !live.has(one)),
          `${said}: a dead id`,
        ).toEqual([]);
        // What was typed here stays.
        for (const row of typed) {
          if (typedBefore.has(row.direction)) continue;
          expect(
            mine.map((one) => one.direction),
            said,
          ).toContain(row.direction);
        }
        const blanks = mine.filter((row) => row.vehicleId === VAN && atmIsBlank(row));
        expect(blanks.length, `${said}: a blank row twice`).toBeLessThan(2);
        // The other desk's own screen, its save answered.
        expect(rebaseAtmDraft(next, base, next), `${said}: its own save`).toEqual(next);
        base = next;
      }
    }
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
