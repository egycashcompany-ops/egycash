// «الطاقم الثابت للصراف الآلي» — the standing crew's wire (docs/12-planning/atm-crew-board.md §22.7.2,
// S14.1), pinned:
//   · SC-2 — a standing row is (van, van slot) and nothing else: the van required, no pair token, no
//     date, no notes (A2): the schema is strict;
//   · SC-3 / ST-colour «يحفظ اللون كمان» — every other field of the board's row is taken as the board
//     takes it, the row's colour included;
//   · SC-21 — the board's plan rules hold, by the board's own refinement (`atmCrewPlanIssuesToZod`);
//   · §22.7.2 — what a projection leaves off is named by `ATM_STANDING_LEFT_OFF_WHAT`.
// Every id is invented.
import { describe, expect, it } from 'vitest';
import { ATM_BRANCH_LINKS_MAX } from './atm-settings.js';
import { ATM_STANDING_LEFT_OFF_WHAT, type SaveAtmCrewRow } from './atm-crew.js';
import {
  AtmStandingCrewQuerySchema,
  SaveAtmStandingCrewSchema,
  SaveAtmStandingRowSchema,
} from './atm-standing-crew.js';

const BRANCH = '64e000000000000000000001';
const VAN_1 = '64e0000000000000000000a1';
const VAN_2 = '64e0000000000000000000b2';
const P1 = '64e0000000000000000000c1';
const P2 = '64e0000000000000000000c2';
const SECTOR = '64e0000000000000000000e1';
const TYPE = '64e0000000000000000000f1';
const ROW_1 = '64e0000000000000000000d1';
const PAIR = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

type StandingRow = Omit<SaveAtmCrewRow, 'vehicleId' | 'pairToken'> & { vehicleId: string };

const row = (over: Partial<StandingRow> = {}): StandingRow => ({
  vehicleId: VAN_1,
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

const page = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  branchId: BRANCH,
  version: 0,
  filedAs: [BRANCH],
  vehicleIds: [VAN_1, VAN_2],
  rowsStamp: 'a-stamp-the-read-answered',
  rows,
  ...over,
});

/** The plan codes the refinement raised, each with the path it names. */
const issuesOf = (rows: unknown[]) => {
  const parsed = SaveAtmStandingCrewSchema.safeParse(page(rows));
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({ path: issue.path, message: issue.message }));
};

describe('a standing row (SC-2, SC-3)', () => {
  it('takes a row of a van with every field the board’s row takes', () => {
    const parsed = SaveAtmStandingRowSchema.parse(
      row({
        id: ROW_1,
        shift: 'both',
        sectorId: SECTOR,
        direction: '  المعادي  ',
        plannedTime: '07:30',
        shiftTypeId: TYPE,
        rowColour: 'sky',
        leaderEmployeeId: P1,
        specialist1EmployeeId: P2,
      }),
    );
    expect(parsed).toEqual(
      row({
        id: ROW_1,
        shift: 'both',
        sectorId: SECTOR,
        direction: 'المعادي',
        plannedTime: '07:30',
        shiftTypeId: TYPE,
        rowColour: 'sky',
        leaderEmployeeId: P1,
        specialist1EmployeeId: P2,
      }),
    );
  });

  // ST-colour «يحفظ اللون كمان»: the colour is the board's field, read the board's way.
  it('takes the row’s colour as the board does: a palette name, «بدون لون», a Round-20 name mapped, none', () => {
    expect(SaveAtmStandingRowSchema.parse(row({ rowColour: 'emerald' })).rowColour).toBe('emerald');
    expect(SaveAtmStandingRowSchema.parse(row({ rowColour: 'none' })).rowColour).toBe('none');
    expect(
      SaveAtmStandingRowSchema.parse({ ...row(), rowColour: 'yellow' }).rowColour,
      'Round 20’s yellow is the palette’s gold',
    ).toBe('gold');
    expect(SaveAtmStandingRowSchema.parse(row({ rowColour: null })).rowColour).toBeNull();
    expect(SaveAtmStandingRowSchema.safeParse({ ...row(), rowColour: 'plaid' }).success).toBe(
      false,
    );
  });

  it('refuses a row without a van: no van-less standing row', () => {
    expect(SaveAtmStandingRowSchema.safeParse({ ...row(), vehicleId: null }).success).toBe(false);
    const noVan: Record<string, unknown> = { ...row() };
    delete noVan.vehicleId;
    expect(SaveAtmStandingRowSchema.safeParse(noVan).success).toBe(false);
  });

  it('refuses a pair token, even null, notes and a date (strict)', () => {
    for (const extra of [
      { pairToken: PAIR },
      { pairToken: null },
      { notes: 'x' },
      { date: '2026-12-10' },
      { branchId: BRANCH },
    ]) {
      expect(
        SaveAtmStandingRowSchema.safeParse({ ...row(), ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
  });
});

describe('the whole page (SC-6, SC-21)', () => {
  // §26 — a tab opened before there were two names none: it read the first, and saves the first.
  it('is one of the two standing crews, the first when none is named', () => {
    expect(SaveAtmStandingCrewSchema.parse(page([])).ordinal).toBe('first');
    expect(SaveAtmStandingCrewSchema.parse(page([], { ordinal: 'second' })).ordinal).toBe('second');
    expect(SaveAtmStandingCrewSchema.safeParse(page([], { ordinal: 'third' })).success).toBe(false);
    expect(AtmStandingCrewQuerySchema.parse({ branchId: BRANCH }).ordinal).toBe('first');
    expect(AtmStandingCrewQuerySchema.parse({ branchId: BRANCH, ordinal: 'second' }).ordinal).toBe(
      'second',
    );
  });

  it('takes the page’s branch, version, filedAs, vans and rows', () => {
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()])).success).toBe(true);
    expect(SaveAtmStandingCrewSchema.safeParse(page([])).success).toBe(true);
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()], { version: -1 })).success).toBe(false);
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()], { filedAs: [] })).success).toBe(false);
    expect(
      SaveAtmStandingCrewSchema.safeParse(
        page([row()], { filedAs: Array.from({ length: ATM_BRANCH_LINKS_MAX + 2 }, () => BRANCH) }),
      ).success,
    ).toBe(false);
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()], { date: '2026-12-10' })).success).toBe(
      false,
    );
    expect(
      SaveAtmStandingCrewSchema.safeParse(page(Array.from({ length: 501 }, () => row()))).success,
    ).toBe(false);
  });

  it('takes the vans the page drew, required (code review of §22, 2026-12-09): a van holding standing rows that joined the branch since the read is then told from one the desk emptied', () => {
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()], { vehicleIds: [] })).success).toBe(
      true,
    );
    const without: Record<string, unknown> = page([row()]);
    delete without.vehicleIds;
    expect(SaveAtmStandingCrewSchema.safeParse(without).success).toBe(false);
    expect(
      SaveAtmStandingCrewSchema.safeParse(page([row()], { vehicleIds: ['T07'] })).success,
    ).toBe(false);
    expect(
      SaveAtmStandingCrewSchema.safeParse(
        page([row()], { vehicleIds: Array.from({ length: 501 }, () => VAN_1) }),
      ).success,
    ).toBe(false);
  });

  it('takes the stamp of the rows the page drew, required (second code review of §22, 2026-12-13): rows another page wrote while Fleet had a drawn van there are then told from the rows the page drew', () => {
    const without: Record<string, unknown> = page([row()]);
    delete without.rowsStamp;
    expect(SaveAtmStandingCrewSchema.safeParse(without).success).toBe(false);
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()], { rowsStamp: '' })).success).toBe(
      false,
    );
    expect(
      SaveAtmStandingCrewSchema.safeParse(page([row()], { rowsStamp: 'x'.repeat(129) })).success,
    ).toBe(false);
    expect(SaveAtmStandingCrewSchema.safeParse(page([row()], { rowsStamp: 7 })).success).toBe(
      false,
    );
  });

  it('refuses two main rows of one van, and «صباحي ومسائي» with an evening row — on the later row’s shift', () => {
    expect(issuesOf([row({ shift: 'morning' }), row({ shift: 'both' })])).toEqual([
      { path: ['rows', 1, 'shift'], message: 'VAN_SHIFT_TAKEN' },
    ]);
    expect(issuesOf([row({ shift: 'both' }), row({ shift: 'evening' })])).toEqual([
      { path: ['rows', 1, 'shift'], message: 'VAN_SHIFT_TAKEN' },
    ]);
    expect(issuesOf([row({ shift: 'morning' }), row({ shift: 'evening' })])).toEqual([]);
    expect(issuesOf([row({ shift: 'morning' }), row({ vehicleId: VAN_2 })])).toEqual([]);
  });

  it('refuses one person on two morning rows; a morning and an evening row may repeat him', () => {
    expect(
      issuesOf([
        row({ leaderEmployeeId: P1 }),
        row({ vehicleId: VAN_2, specialist1EmployeeId: P1 }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'specialist1EmployeeId'], message: 'PERSON_SHIFT_TAKEN' }]);
    expect(
      issuesOf([
        row({ leaderEmployeeId: P1 }),
        row({ vehicleId: VAN_2, shift: 'evening', leaderEmployeeId: P1 }),
      ]),
    ).toEqual([]);
  });

  it('compares ids lowercased: one person in two cases is one, one saved id twice is a duplicate', () => {
    expect(
      issuesOf([
        row({ leaderEmployeeId: P1 }),
        row({ vehicleId: VAN_2, specialist2EmployeeId: P1.toUpperCase() }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'specialist2EmployeeId'], message: 'PERSON_SHIFT_TAKEN' }]);
    expect(
      issuesOf([
        row({ id: ROW_1 }),
        row({ id: ROW_1.toUpperCase(), vehicleId: VAN_2, shift: 'evening' }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'id'], message: 'DUPLICATE_ROW_ID' }]);
  });
});

describe('the page’s read', () => {
  it('names one branch, required', () => {
    expect(AtmStandingCrewQuerySchema.safeParse({ branchId: BRANCH }).success).toBe(true);
    expect(AtmStandingCrewQuerySchema.safeParse({}).success).toBe(false);
    expect(
      AtmStandingCrewQuerySchema.safeParse({ branchId: BRANCH, date: '2026-12-10' }).success,
    ).toBe(false);
  });
});

describe('what a projection leaves off (§22.7.2)', () => {
  it('names a row, each slot, the sector, the type and the direction', () => {
    expect(ATM_STANDING_LEFT_OFF_WHAT).toEqual([
      'row',
      'leaderEmployeeId',
      'specialist1EmployeeId',
      'specialist2EmployeeId',
      'sectorId',
      'shiftTypeId',
      'direction',
    ]);
  });
});
