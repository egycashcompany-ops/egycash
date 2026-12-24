// «الطاقم الثابت للصراف الآلي» — the standing page's rows and what «حفظ» sends
// (docs/12-planning/atm-crew-board.md §22.8.1, §22.8.3; SC-2, SC-3, SC-4). Every id, code and name
// below is invented; the ids are hex, so the server's own schema reads what is sent.
import { describe, expect, it } from 'vitest';
import {
  ErrorCodes,
  SaveAtmStandingCrewSchema,
  type AtmStandingCrewDto,
  type AtmStandingRowDto,
  type AtmStandingVanDto,
} from '@ecms/contracts';
import {
  addOtherShift,
  addableShift,
  atmChangeCount,
  atmPlanRefusal,
  atmSentRows,
  discardAtmRow,
  isShiftRefusal,
  rebaseAtmDraft,
  setShift,
  type AtmPlanRow,
} from './atm-crew-plan';
import { vanName } from '../../operations/lib/crew-vehicles';
import { discardStandingRow, toAtmStandingPlan, toAtmStandingRows } from './atm-standing-plan';

const BRANCH = 'b8000000000000000000a001';
const LINKED = 'b8000000000000000000a002';
const V1 = 'a8000000000000000000c001'; // nothing standing
const V2 = 'a8000000000000000000c002'; // a standing main row and evening row
const V3 = 'a8000000000000000000c003'; // a standing «صباحي ومسائي» row, in the workshop today
const L1 = 'e8000000000000000000a001';
const S1 = 'e8000000000000000000a011';
const S2 = 'e8000000000000000000a012';

const standing = (id: string, over: Partial<AtmStandingRowDto> = {}): AtmStandingRowDto => ({
  id,
  vehicleId: V2,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  createdAt: '2099-01-01T08:00:00.000Z',
  ...over,
});

const van = (
  vehicleId: string,
  code: string,
  over: Partial<AtmStandingVanDto> = {},
): AtmStandingVanDto => ({
  vehicleId,
  vehicleCode: code,
  uncoded: null,
  main: null,
  evening: null,
  ...over,
});

const page = (over: Partial<AtmStandingCrewDto> = {}): AtmStandingCrewDto => ({
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' } },
  ordinal: 'first',
  canPlan: true,
  version: 3,
  filedAs: [BRANCH, LINKED],
  vans: [
    van(V1, 'ATM-T81'),
    van(V2, 'ATM-T82', {
      main: standing('f8000000000000000000a002', {
        leaderEmployeeId: L1,
        sectorId: 'd8000000000000000000a001',
        rowColour: 'teal',
      }),
      evening: standing('f8000000000000000000a012', {
        shift: 'evening',
        specialist1EmployeeId: S1,
        rowColour: 'sky',
      }),
    }),
    van(V3, 'ATM-T83', {
      main: standing('f8000000000000000000a003', {
        vehicleId: V3,
        shift: 'both',
        specialist2EmployeeId: S2,
      }),
    }),
  ],
  workshopVehicleIds: [V3],
  unidentifiedVehicles: 0,
  rowsStamp: 'stamp-of-the-rows-read',
  people: [],
  peopleSource: 'configured',
  notInCrew: 0,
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

describe('toAtmStandingRows — every van a row', () => {
  const rows = toAtmStandingRows(page());

  it('draws every van a main row, its evening row under it', () => {
    expect(rows.map((row) => row.key)).toEqual([
      `van:${V1}`,
      `van:${V2}`,
      `van:${V2}:evening`,
      `van:${V3}`,
    ]);
    expect(rowOf(rows, `van:${V1}`)).toMatchObject({
      shift: 'morning',
      crewId: null,
      slots: { captain: [], specialist1: [], specialist2: [] },
    });
  });

  it('every row is a listed ATM van’s: on the list, an ATM van, no drivers, no pair token', () => {
    for (const row of rows) {
      expect(row, row.key).toMatchObject({
        onRoster: true,
        isAtmVan: true,
        drivers: [],
        pairToken: null,
        notes: null,
      });
    }
  });

  it('keeps each row’s own: its saved id, its crew, its fields and its colour (ST-colour)', () => {
    expect(rowOf(rows, `van:${V2}`)).toMatchObject({
      crewId: 'f8000000000000000000a002',
      vehicleCode: 'ATM-T82',
      sectorId: 'd8000000000000000000a001',
      rowColour: 'teal',
      slots: { captain: [L1], specialist1: [], specialist2: [] },
    });
    expect(rowOf(rows, `van:${V2}:evening`)).toMatchObject({
      crewId: 'f8000000000000000000a012',
      shift: 'evening',
      rowColour: 'sky',
      slots: { captain: [], specialist1: [S1], specialist2: [] },
    });
    expect(rowOf(rows, `van:${V3}`)).toMatchObject({
      shift: 'both',
      crewId: 'f8000000000000000000a003',
    });
  });

  it('no answer yet: no rows', () => {
    expect(toAtmStandingRows(undefined)).toEqual([]);
  });
});

describe('toAtmStandingPlan — what «حفظ» sends', () => {
  const answered = page();
  const rows = toAtmStandingRows(answered);

  it('sends no blank main row, each row’s colour, no date and no pair token; keeps the ids', () => {
    const plan = toAtmStandingPlan(BRANCH, answered, rows);
    expect(plan.body).toMatchObject({ branchId: BRANCH, version: 3, filedAs: [BRANCH, LINKED] });
    expect(plan.body).not.toHaveProperty('date');
    expect(plan.keys).toEqual([`van:${V2}`, `van:${V2}:evening`, `van:${V3}`]);
    expect(plan.body.rows[0]).toEqual({
      id: 'f8000000000000000000a002',
      vehicleId: V2,
      shift: 'morning',
      sectorId: 'd8000000000000000000a001',
      direction: null,
      plannedTime: null,
      shiftTypeId: null,
      rowColour: 'teal',
      leaderEmployeeId: L1,
      specialist1EmployeeId: null,
      specialist2EmployeeId: null,
    });
    expect(plan.body.rows[1]).toMatchObject({ id: 'f8000000000000000000a012', rowColour: 'sky' });
    for (const row of plan.body.rows) expect(row).not.toHaveProperty('pairToken');
    // The server's own schema takes it as sent.
    expect(SaveAtmStandingCrewSchema.safeParse(plan.body).success).toBe(true);
  });

  it('names the crew the answer was, so a page of the second is never saved as the first (§26)', () => {
    expect(toAtmStandingPlan(BRANCH, answered, rows).body.ordinal).toBe('first');
    const second = page({ ordinal: 'second' });
    expect(toAtmStandingPlan(BRANCH, second, toAtmStandingRows(second)).body.ordinal).toBe(
      'second',
    );
  });

  it('sends the vans the page drew, each one, a van with nothing standing too (code review of §22)', () => {
    // The server tells by them a van that joined the branch since this read, holding standing rows
    // the desk never saw, from one whose rows the desk emptied (SC-4).
    const plan = toAtmStandingPlan(BRANCH, answered, rows);
    expect(plan.body.vehicleIds).toEqual([V1, V2, V3]);
    expect(toAtmStandingPlan(BRANCH, page({ vans: [] }), []).body.vehicleIds).toEqual([]);
  });

  it('sends back the stamp of the rows the page drew, as the answer the draft stands on gave it (second code review of §22)', () => {
    // The server tells by it a drawn van's rows another page wrote while Fleet had the van there.
    expect(toAtmStandingPlan(BRANCH, answered, rows).body.rowsStamp).toBe('stamp-of-the-rows-read');
    const next = page({ version: 4, rowsStamp: 'stamp-of-a-later-read' });
    expect(toAtmStandingPlan(BRANCH, next, toAtmStandingRows(next)).body).toMatchObject({
      version: 4,
      rowsStamp: 'stamp-of-a-later-read',
    });
  });

  it('sends a blank evening row; its keys are atmSentRows’', () => {
    const more = addOtherShift(rows, `van:${V1}`, 1, 'a1b2c3d4e5f60718293a4b5c6d7e8f90');
    const plan = toAtmStandingPlan(BRANCH, answered, more);
    expect(plan.keys).toEqual(atmSentRows(more).keys);
    expect(plan.keys).toContain('new:1');
    expect(plan.body.rows[plan.keys.indexOf('new:1')]).toEqual({
      vehicleId: V1,
      shift: 'evening',
      sectorId: null,
      direction: null,
      plannedTime: null,
      shiftTypeId: null,
      rowColour: null,
      leaderEmployeeId: null,
      specialist1EmployeeId: null,
      specialist2EmployeeId: null,
    });
    expect(SaveAtmStandingCrewSchema.safeParse(plan.body).success).toBe(true);
  });

  it('a row the desk changed, on a van Fleet then took off the page: sent without its saved id, so the save names the van on that row (code review of §22)', () => {
    // The desk changes ATM-T82's leader; Fleet moves the van, the stale save reads the page again,
    // and the rebase keeps the changed row. Sent with its saved id it was 409 stale on every save
    // after; sent as a new row, the server refuses the van in its own words, on that row.
    const before = toAtmStandingRows(answered);
    const L2 = 'e8000000000000000000a002';
    const edited = before.map((row) =>
      row.key === `van:${V2}` ? { ...row, slots: { ...row.slots, captain: [L2] } } : row,
    );
    const after = page({ vans: answered.vans.filter((one) => one.vehicleId !== V2) });
    const rebased = rebaseAtmDraft(edited, before, toAtmStandingRows(after));
    expect(rowOf(rebased, `van:${V2}`).crewId).toBe('f8000000000000000000a002');

    const plan = toAtmStandingPlan(BRANCH, after, rebased);
    const index = plan.keys.indexOf(`van:${V2}`);
    expect(plan.body.rows[index]).not.toHaveProperty('id');
    expect(plan.body.rows[index]).toMatchObject({ vehicleId: V2, leaderEmployeeId: L2 });
    expect(plan.body.vehicleIds).toEqual([V1, V3]);
    // A listed van's row keeps its id.
    expect(plan.body.rows[plan.keys.indexOf(`van:${V3}`)]).toMatchObject({
      id: 'f8000000000000000000a003',
    });
    expect(SaveAtmStandingCrewSchema.safeParse(plan.body).success).toBe(true);

    // The server's answer to that row is worded on it — the board's words, its row and box.
    const refusal = atmPlanRefusal(
      {
        code: ErrorCodes.ATM_CREW_VEHICLE_REFUSED,
        details: [
          { field: `body.rows.${index}.vehicleId`, code: 'OTHER_BRANCH', message: 'ATM-T82' },
        ],
      },
      atmSentRows(rebased),
      (id) => id,
      () => null,
    );
    expect(refusal).toMatchObject({
      key: `van:${V2}`,
      message: { key: 'atm.crew.refusal.vehicle.OTHER_BRANCH', vars: { code: 'ATM-T82' } },
    });
  });

  it('that van, when its Fleet code names nothing, is refused by the plate its row shows (second code review of §22)', () => {
    // «دى مشكلة بيظهر عربيات ايه الاصفار دى»: the page names such a van by its plate (Round 32).
    const uncoded = page({
      vans: answered.vans.map((one) =>
        one.vehicleId === V2
          ? { ...one, vehicleCode: '0000', uncoded: { plateNumber: 'ص ث 82', typeName: null } }
          : one,
      ),
    });
    const before = toAtmStandingRows(uncoded);
    const edited = before.map((row) =>
      row.key === `van:${V2}` ? { ...row, plannedTime: '06:30' } : row,
    );
    const after = page({ vans: uncoded.vans.filter((one) => one.vehicleId !== V2) });
    const rebased = rebaseAtmDraft(edited, before, toAtmStandingRows(after));
    const plan = toAtmStandingPlan(BRANCH, after, rebased);
    const index = plan.keys.indexOf(`van:${V2}`);
    expect(plan.body.rows[index]).not.toHaveProperty('id');
    // The body's `vanCodeOf`: the van as a row on the page names it.
    const named = (vehicleId: string): string | null => {
      const onRow = rebased.find((row) => row.vehicleId === vehicleId);
      return onRow === undefined ? null : vanName(onRow);
    };
    expect(
      atmPlanRefusal(
        {
          code: ErrorCodes.ATM_CREW_VEHICLE_REFUSED,
          details: [
            { field: `body.rows.${index}.vehicleId`, code: 'OTHER_BRANCH', message: '0000' },
          ],
        },
        atmSentRows(rebased),
        (id) => id,
        named,
      ),
    ).toMatchObject({
      key: `van:${V2}`,
      message: { key: 'atm.crew.refusal.vehicle.OTHER_BRANCH', vars: { code: 'ص ث 82' } },
    });
  });

  it('a row without a van is never sent from this page', () => {
    const loose: AtmPlanRow = {
      ...rowOf(rows, `van:${V2}`),
      key: 'new:9',
      vehicleId: null,
      crewId: null,
    };
    expect(() => toAtmStandingPlan(BRANCH, answered, [...rows, loose])).toThrow();
  });
});

describe('the board’s rules over the standing rows', () => {
  const rows = toAtmStandingRows(page());

  it('«+» on a van in the workshop today: the standing crew asks no day', () => {
    expect(addableShift(rows, rowOf(rows, `van:${V1}`), new Set([V1, V3]))).toBe('evening');
  });

  it('a van’s row takes any of the three shifts, and its evening row alone is a standing crew (2026-12-23)', () => {
    const night = setShift(rows, `van:${V1}`, 'evening');
    if (isShiftRefusal(night)) throw new Error('V1 has no other row');
    expect(rowOf(night, `van:${V1}`).shift).toBe('evening');
    const answered = page({
      vans: [
        van(V1, 'ATM-T81', {
          evening: standing('f8000000000000000000a021', { vehicleId: V1, shift: 'evening' }),
        }),
      ],
    });
    const read = toAtmStandingRows(answered);
    expect(read.map((row) => row.key)).toEqual([`van:${V1}:evening`]);
    expect(addableShift(read, rowOf(read, `van:${V1}:evening`))).toBe('morning');
    const plan = toAtmStandingPlan(BRANCH, answered, read);
    expect(plan.body.rows).toEqual([
      expect.objectContaining({ id: 'f8000000000000000000a021', shift: 'evening' }),
    ]);
  });

  it('the bin empties a van’s only row, and deletes one of its two', () => {
    const emptied = discardAtmRow(rows, `van:${V3}`);
    expect(rowOf(emptied, `van:${V3}`)).toMatchObject({
      crewId: 'f8000000000000000000a003',
      shift: 'morning',
      rowColour: null,
      sectorId: null,
      slots: { captain: [], specialist1: [], specialist2: [] },
    });
    const night = discardAtmRow(rows, `van:${V2}`);
    expect(night.filter((row) => row.vehicleId === V2).map((row) => row.key)).toEqual([
      `van:${V2}:evening`,
    ]);
    const evening = discardAtmRow(rows, `van:${V2}:evening`);
    expect(evening.some((row) => row.key === `van:${V2}:evening`)).toBe(false);
    expect(evening.some((row) => row.key === `van:${V2}`)).toBe(true);
  });
});

describe('the bin on a row of a van the page no longer lists (second code review of §22)', () => {
  // The desk changes ATM-T82's leader; Fleet moves the van to another branch; the stale save reads
  // the page again, the rebase keeps the changed row, and the save refuses its van on that row
  // (OTHER_BRANCH). §22.8.3: the desk bins the row.
  const answered = page();
  const before = toAtmStandingRows(answered);
  const L2 = 'e8000000000000000000a002';
  const edited = before.map((row) =>
    row.key === `van:${V2}` ? { ...row, slots: { ...row.slots, captain: [L2] } } : row,
  );
  const away = page({
    version: 4,
    rowsStamp: 'stamp-without-ATM-T82',
    vans: answered.vans.filter((one) => one.vehicleId !== V2),
  });
  const awayRows = toAtmStandingRows(away);
  const rebased = rebaseAtmDraft(edited, before, awayRows);

  it('takes the row off the page: nothing of the van drawn, nothing left to save', () => {
    expect(rowOf(rebased, `van:${V2}`).crewId).toBe('f8000000000000000000a002');
    const binned = discardStandingRow(rebased, awayRows, `van:${V2}`);
    expect(binned.filter((row) => row.vehicleId === V2)).toEqual([]);
    expect(atmChangeCount(binned, awayRows)).toBe(0);
    // Another answer without the van keeps it off.
    const later = toAtmStandingRows(page({ ...away, version: 5 }));
    expect(rebaseAtmDraft(binned, awayRows, later).filter((row) => row.vehicleId === V2)).toEqual(
      [],
    );
  });

  it('Fleet brings the van back with the rows the other branch changed: they arrive as saved, and «حفظ» names them — none deleted unseen (SC-4)', () => {
    const binned = discardStandingRow(rebased, awayRows, `van:${V2}`);
    const back = page({
      version: 5,
      rowsStamp: 'stamp-with-ATM-T82-back',
      vans: answered.vans.map((one) =>
        one.vehicleId === V2 && one.main !== null
          ? { ...one, main: { ...one.main, plannedTime: '07:45' } }
          : one,
      ),
    });
    const backRows = toAtmStandingRows(back);
    const drawn = rebaseAtmDraft(binned, awayRows, backRows);
    expect(rowOf(drawn, `van:${V2}`)).toMatchObject({
      crewId: 'f8000000000000000000a002',
      plannedTime: '07:45',
      rowColour: 'teal',
      slots: { captain: [L1], specialist1: [], specialist2: [] },
    });
    expect(atmChangeCount(drawn, backRows)).toBe(0);
    const ids = toAtmStandingPlan(BRANCH, back, drawn).body.rows.map((row) => row.id);
    expect(ids).toEqual([
      'f8000000000000000000a002',
      'f8000000000000000000a012',
      'f8000000000000000000a003',
    ]);
  });

  it('its evening row the desk changed goes too, with the main row', () => {
    const both = edited.map((row) =>
      row.key === `van:${V2}:evening` ? { ...row, plannedTime: '19:00' } : row,
    );
    const kept = rebaseAtmDraft(both, before, awayRows);
    expect(kept.filter((row) => row.vehicleId === V2)).toHaveLength(2);
    expect(
      discardStandingRow(kept, awayRows, `van:${V2}`).filter((row) => row.vehicleId === V2),
    ).toEqual([]);
  });

  it('a listed van’s rows are binned as the board bins them', () => {
    for (const key of [`van:${V2}`, `van:${V2}:evening`, `van:${V3}`]) {
      expect(discardStandingRow(before, before, key), key).toEqual(discardAtmRow(before, key));
    }
  });
});
