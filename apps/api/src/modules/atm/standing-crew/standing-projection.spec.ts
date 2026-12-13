// The standing crew projected onto an unsaved day (docs/12-planning/atm-crew-board.md §22.6, SC-9,
// SC-11, SC-12), PURE — one case per row of §22.6.2's table, then the property that ties it to the
// save: what is shown, the save's own checks accept.
//   · ST-alone «يظهر لوحده زي الحركة» — computed, never written: the module reads nothing;
//   · ST-off «تظهر بطاقمها» — a van Fleet did not roster is brought on with its crew, unless the
//     workshop holds it that day;
//   · question 20's default — a roster van in the workshop keeps its row and loses its crew that day.
// Every id and code is invented.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  atmCrewPlanIssues,
  type OperationsCrewAvailability,
  type SaveAtmCrewRow,
} from '@ecms/contracts';
import {
  catalogRefusalDetails,
  newlyChosen,
  newlyPlacedPeople,
  newlyPlacedVans,
  personRefusalDetails,
  takenElsewhereDetails,
  vanRefusalDetails,
  type AtmPersonCheckFacts,
  type AtmSavedRow,
  type AtmVanCheckFacts,
} from '../crew/crew-plan-checks';
import {
  projectStandingCrew,
  type StandingProjectionInput,
  type StandingProjectionRow,
} from './standing-projection';

const A = '64f600000000000000000001';
const L = '64f600000000000000000003'; // works as A
const ATM_OP = '64f6000000000000000000f1';
const SECTOR_ON = '64f6000000000000000000e1';
const SECTOR_OFF = '64f6000000000000000000e2';
const TYPE_ON = '64f6000000000000000000e3';
const TYPE_GONE = '64f6000000000000000000e4';
const V = (n: number) => `64f60000000000000000a${String(n).padStart(3, '0')}`;
const P = (n: number) => `64f60000000000000000c${String(n).padStart(3, '0')}`;
const code = (n: number) => `ATM-T${String(n).padStart(2, '0')}`;

const vanFacts = (n: number, over: Partial<AtmVanCheckFacts> = {}): AtmVanCheckFacts => ({
  code: code(n),
  active: true,
  operationId: ATM_OP,
  branchId: n === 6 ? L : A,
  ...over,
});

const row = (n: number, over: Partial<StandingProjectionRow> = {}): StandingProjectionRow => ({
  vehicleId: V(n),
  shift: 'morning',
  sectorId: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  direction: null,
  directionRefused: null,
  ...over,
});

const person = (over: Partial<AtmPersonCheckFacts> = {}): AtmPersonCheckFacts => ({
  status: 'active',
  inCrew: true,
  role: 'specialist',
  roleRecorded: true,
  ...over,
});

let savedIds = 0;
const other = (over: Partial<AtmSavedRow>): AtmSavedRow => {
  savedIds += 1;
  return {
    id: `64f60000000000000000d${String(savedIds).padStart(3, '0')}`,
    vehicleId: null,
    shift: 'morning',
    sectorId: null,
    shiftTypeId: null,
    leaderEmployeeId: null,
    specialist1EmployeeId: null,
    specialist2EmployeeId: null,
    ...over,
  };
};

/** Vans 1 and 2 on the day's roster; 3, 4 and 5 off it; 6 the linked source's, off it. */
const input = (over: Partial<StandingProjectionInput> = {}): StandingProjectionInput => ({
  rows: [],
  vans: new Map([1, 2, 3, 4, 5, 6].map((n) => [V(n), vanFacts(n)])),
  atmOperationIds: new Set([ATM_OP]),
  filedAs: new Set([A, L]),
  onRoster: new Set([V(1), V(2)]),
  inWorkshop: new Set(),
  people: new Map([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [P(n), person()])),
  away: new Map(),
  activeSectors: new Map([
    [SECTOR_ON, true],
    [SECTOR_OFF, false],
  ]),
  activeTypes: new Map([[TYPE_ON, true]]),
  others: [],
  vanCode: (vehicleId) => code(Number(vehicleId.slice(-3))),
  ...over,
});

/** A projected row as the board's save receives it from the web: a new row, no id, no token. */
const asSent = (projected: ReturnType<typeof projectStandingCrew>['rows']): SaveAtmCrewRow[] =>
  projected.map((r) => ({ ...r }));

describe('row 1 — off the roster: not in the workshop that day (save step 4)', () => {
  it('leaves off a row whose van is off the roster and in the workshop', () => {
    const out = projectStandingCrew(
      input({
        rows: [row(3, { leaderEmployeeId: P(1) }), row(4, { plannedTime: '07:00' })],
        inWorkshop: new Set([V(3)]),
      }),
    );
    expect(out.rows.map((r) => r.vehicleId)).toEqual([V(4)]);
    expect(out.leftOff).toEqual([
      {
        vehicleId: V(3),
        vehicleCode: 'ATM-T03',
        vanSlot: 'main',
        shift: 'morning',
        what: 'row',
        code: 'IN_WORKSHOP',
        employeeId: null,
      },
    ]);
  });

  it('projects an off-roster van not in the workshop with its crew (ST-off «تظهر بطاقمها»)', () => {
    const out = projectStandingCrew(input({ rows: [row(4, { leaderEmployeeId: P(1) })] }));
    expect(out.rows).toEqual([
      {
        vehicleId: V(4),
        shift: 'morning',
        sectorId: null,
        direction: null,
        plannedTime: null,
        shiftTypeId: null,
        rowColour: null,
        leaderEmployeeId: P(1),
        specialist1EmployeeId: null,
        specialist2EmployeeId: null,
      },
    ]);
    expect(out.leftOff).toEqual([]);
  });
});

describe('row 2 — no other branch holds the van in that van slot (save step 9)', () => {
  it('leaves off the row another branch’s saved row holds, and keeps the van’s other slot', () => {
    const out = projectStandingCrew(
      input({
        rows: [
          row(1, { plannedTime: '07:00' }),
          row(1, { shift: 'evening', plannedTime: '17:00' }),
        ],
        others: [other({ vehicleId: V(1), shift: 'both' })],
      }),
    );
    expect(out.rows.map((r) => [r.vehicleId, r.shift])).toEqual([[V(1), 'evening']]);
    expect(out.leftOff).toEqual([
      expect.objectContaining({ vehicleId: V(1), vanSlot: 'main', what: 'row', code: 'TAKEN' }),
    ]);
  });
});

describe('row 3 — on the roster and in the workshop (question 20’s default)', () => {
  it('keeps the row with its fields and withdraws every seat', () => {
    const out = projectStandingCrew(
      input({
        rows: [
          row(1, {
            shift: 'both',
            sectorId: SECTOR_ON,
            direction: 'المعادي',
            plannedTime: '07:00',
            shiftTypeId: TYPE_ON,
            rowColour: 'sky',
            leaderEmployeeId: P(1),
            specialist1EmployeeId: P(2),
            specialist2EmployeeId: P(3),
          }),
        ],
        inWorkshop: new Set([V(1)]),
      }),
    );
    expect(out.rows).toEqual([
      {
        vehicleId: V(1),
        shift: 'both',
        sectorId: SECTOR_ON,
        direction: 'المعادي',
        plannedTime: '07:00',
        shiftTypeId: TYPE_ON,
        rowColour: 'sky',
        leaderEmployeeId: null,
        specialist1EmployeeId: null,
        specialist2EmployeeId: null,
      },
    ]);
    expect(out.leftOff.map((e) => [e.what, e.code, e.employeeId, e.shift])).toEqual([
      ['leaderEmployeeId', 'IN_WORKSHOP', P(1), 'both'],
      ['specialist1EmployeeId', 'IN_WORKSHOP', P(2), 'both'],
      ['specialist2EmployeeId', 'IN_WORKSHOP', P(3), 'both'],
    ]);
  });
});

describe('row 4 — each seat as save step 5 asks it', () => {
  it('empties the seat with the save’s code, in the save’s order', () => {
    const away = new Map<string, OperationsCrewAvailability>([
      [P(4), 'absent'],
      [P(5), 'onLeave'],
      [P(2), 'absent'],
    ]);
    const people = new Map([
      [P(2), person({ status: 'exited' })], // exited AND absent → EXITED
      [P(3), person({ inCrew: false })],
      [P(4), person()],
      [P(5), person()],
      [P(6), person({ roleRecorded: false })],
      [P(7), person({ role: 'leader' })],
      [P(8), person({ role: 'reserve' })],
    ]);
    const out = projectStandingCrew(
      input({
        people,
        away,
        rows: [
          row(1, { leaderEmployeeId: P(9), specialist1EmployeeId: P(2) }),
          row(2, {
            leaderEmployeeId: P(3),
            specialist1EmployeeId: P(4),
            specialist2EmployeeId: P(5),
          }),
          row(4, {
            leaderEmployeeId: P(6),
            specialist1EmployeeId: P(7),
            specialist2EmployeeId: P(8),
          }),
        ],
      }),
    );
    expect(out.leftOff.map((e) => [e.vehicleId, e.what, e.code, e.employeeId])).toEqual([
      [V(1), 'leaderEmployeeId', 'NOT_CREW', P(9)],
      [V(1), 'specialist1EmployeeId', 'EXITED', P(2)],
      [V(2), 'leaderEmployeeId', 'NOT_CREW', P(3)],
      [V(2), 'specialist1EmployeeId', 'ABSENT', P(4)],
      [V(2), 'specialist2EmployeeId', 'ON_LEAVE', P(5)],
      [V(4), 'leaderEmployeeId', 'NO_ROLE', P(6)],
      [V(4), 'specialist1EmployeeId', 'WRONG_SLOT', P(7)],
      [V(4), 'specialist2EmployeeId', 'RESERVE_SLOT', P(8)],
    ]);
    expect(
      out.rows.every(
        (r) =>
          r.leaderEmployeeId === null &&
          r.specialist1EmployeeId === null &&
          r.specialist2EmployeeId === null,
      ),
    ).toBe(true);
  });
});

describe('row 5 — no other branch seats him in a clashing shift (save step 9)', () => {
  it('empties a seat another branch’s morning row holds, keeps one only its evening row holds', () => {
    const out = projectStandingCrew(
      input({
        rows: [row(1, { leaderEmployeeId: P(1) }), row(2, { leaderEmployeeId: P(2) })],
        others: [
          // Another branch's live rows of the date (B's): the read has taken out `filedAs`.
          other({ shift: 'morning', specialist1EmployeeId: P(1) }),
          other({ shift: 'evening', specialist2EmployeeId: P(2) }),
        ],
      }),
    );
    expect(out.rows.map((r) => r.leaderEmployeeId)).toEqual([null, P(2)]);
    expect(out.leftOff).toEqual([
      expect.objectContaining({
        vehicleId: V(1),
        what: 'leaderEmployeeId',
        code: 'TAKEN',
        employeeId: P(1),
      }),
    ]);
  });
});

describe('row 6 — the sector and the type: live and active (save step 6)', () => {
  it('empties an archived sector and a deleted type', () => {
    const out = projectStandingCrew(
      input({
        rows: [
          row(1, { sectorId: SECTOR_OFF, shiftTypeId: TYPE_GONE, plannedTime: '07:00' }),
          row(2, { sectorId: SECTOR_ON, shiftTypeId: TYPE_ON }),
        ],
      }),
    );
    expect(out.rows.map((r) => [r.sectorId, r.shiftTypeId, r.plannedTime])).toEqual([
      [null, null, '07:00'],
      [SECTOR_ON, TYPE_ON, null],
    ]);
    expect(out.leftOff.map((e) => [e.vehicleId, e.what, e.code, e.employeeId])).toEqual([
      [V(1), 'sectorId', 'NOT_ACTIVE', null],
      [V(1), 'shiftTypeId', 'NOT_ACTIVE', null],
    ]);
  });
});

describe('row 7 — the direction, as a new row’s (save step 7)', () => {
  it('leaves off a direction the store rule refuses, with its code', () => {
    const out = projectStandingCrew(
      input({
        rows: [
          row(1, { direction: null, directionRefused: 'TOO_BIG', plannedTime: '07:00' }),
          row(2, { direction: 'طريق تجريبي' }),
        ],
      }),
    );
    expect(out.rows.map((r) => r.direction)).toEqual([null, 'طريق تجريبي']);
    expect(out.leftOff).toEqual([
      expect.objectContaining({
        vehicleId: V(1),
        what: 'direction',
        code: 'TOO_BIG',
        employeeId: null,
      }),
    ]);
  });
});

describe('row 8 — the plan schema as the last guard, again until it finds nothing', () => {
  it('empties the later seat of one person on a morning row of the target’s van and of the linked source’s', () => {
    const out = projectStandingCrew(
      input({
        rows: [row(1, { specialist1EmployeeId: P(1) }), row(6, { leaderEmployeeId: P(1) })],
      }),
    );
    expect(out.rows.map((r) => [r.vehicleId, r.specialist1EmployeeId, r.leaderEmployeeId])).toEqual(
      [
        [V(1), P(1), null],
        [V(6), null, null],
      ],
    );
    expect(out.leftOff).toEqual([
      {
        vehicleId: V(6),
        vehicleCode: 'ATM-T06',
        vanSlot: 'main',
        shift: 'morning',
        what: 'leaderEmployeeId',
        code: 'PERSON_SHIFT_TAKEN',
        employeeId: P(1),
      },
    ]);
  });

  it('meets no issue a row left off by row 1 would have caused', () => {
    const out = projectStandingCrew(
      input({
        rows: [row(3, { leaderEmployeeId: P(1) }), row(4, { leaderEmployeeId: P(1) })],
        inWorkshop: new Set([V(3)]),
      }),
    );
    expect(out.rows.map((r) => [r.vehicleId, r.leaderEmployeeId])).toEqual([[V(4), P(1)]]);
    expect(out.leftOff.map((e) => e.code)).toEqual(['IN_WORKSHOP']);
  });

  it('leaves off the later of a van’s two clashing rows, and the evening may repeat a person', () => {
    const out = projectStandingCrew(
      input({
        rows: [
          row(1, { shift: 'both', leaderEmployeeId: P(1) }),
          row(1, { shift: 'evening', leaderEmployeeId: P(2) }),
          row(2, { shift: 'evening', specialist1EmployeeId: P(1) }),
        ],
      }),
    );
    expect(out.rows.map((r) => [r.vehicleId, r.shift])).toEqual([
      [V(1), 'both'],
      [V(2), 'evening'],
    ]);
    // The «صباحي ومسائي» row works the evening too: the evening seat of P1 clashes with it.
    expect(out.leftOff.map((e) => [e.vehicleId, e.shift, e.what, e.code])).toEqual([
      [V(1), 'evening', 'row', 'VAN_SHIFT_TAKEN'],
      [V(2), 'evening', 'specialist1EmployeeId', 'PERSON_SHIFT_TAKEN'],
    ]);
  });

  it('carries no id and no pair token, so no entry is DUPLICATE_ROW_ID or PAIR_TAKEN', () => {
    const out = projectStandingCrew(
      input({ rows: [row(1, { leaderEmployeeId: P(1) }), row(2, { leaderEmployeeId: P(1) })] }),
    );
    for (const r of out.rows) {
      expect(r).not.toHaveProperty('id');
      expect(r).not.toHaveProperty('pairToken');
    }
    expect(out.leftOff.map((e) => e.code)).toEqual(['PERSON_SHIFT_TAKEN']);
    expect(out.leftOff.some((e) => ['DUPLICATE_ROW_ID', 'PAIR_TAKEN'].includes(e.code))).toBe(
      false,
    );
  });
});

describe('the property: what is shown, the save’s own checks accept (SC-12)', () => {
  const EMPTY = new Map<string, AtmSavedRow>();
  const table: [string, StandingProjectionInput][] = [
    [
      'everything at once',
      input({
        rows: [
          row(1, { leaderEmployeeId: P(1), specialist1EmployeeId: P(2), sectorId: SECTOR_OFF }),
          row(1, { shift: 'evening', leaderEmployeeId: P(1) }),
          row(2, { leaderEmployeeId: P(3), specialist2EmployeeId: P(4), shiftTypeId: TYPE_GONE }),
          row(3, { leaderEmployeeId: P(5) }),
          row(4, { leaderEmployeeId: P(2), specialist1EmployeeId: P(6) }),
          row(5, { shift: 'both', specialist1EmployeeId: P(7) }),
          row(6, { leaderEmployeeId: P(1), directionRefused: 'TOO_SMALL' }),
        ],
        inWorkshop: new Set([V(2), V(3)]),
        away: new Map([[P(6), 'absent']]),
        people: new Map([
          [P(1), person({ role: 'leader' })],
          [P(2), person()],
          [P(3), person()],
          [P(4), person()],
          [P(5), person()],
          [P(6), person()],
          [P(7), person({ role: 'leader' })],
        ]),
        others: [
          other({ vehicleId: V(4), shift: 'morning' }),
          other({ shift: 'morning', leaderEmployeeId: P(2) }),
        ],
      }),
    ],
    [
      'a source’s and a target’s crews meeting',
      input({
        rows: [
          row(1, { leaderEmployeeId: P(1), specialist1EmployeeId: P(2) }),
          row(6, { leaderEmployeeId: P(2), specialist1EmployeeId: P(1) }),
          row(6, { shift: 'evening', leaderEmployeeId: P(2) }),
        ],
      }),
    ],
    ['nothing standing', input()],
  ];

  it.each(table)('%s', (_name, given) => {
    const { rows } = projectStandingCrew(given);
    const sent = asSent(rows);
    const vans = vanRefusalDetails(newlyPlacedVans(sent, EMPTY), {
      vans: given.vans,
      atmOperationIds: given.atmOperationIds,
      filedAs: given.filedAs,
      onRoster: given.onRoster,
      inWorkshop: given.inWorkshop,
    });
    const people = personRefusalDetails(newlyPlacedPeople(sent, EMPTY), given.people, given.away);
    const sectors = catalogRefusalDetails(
      newlyChosen(sent, EMPTY, 'sectorId'),
      given.activeSectors,
      'sectorId',
    );
    const types = catalogRefusalDetails(
      newlyChosen(sent, EMPTY, 'shiftTypeId'),
      given.activeTypes,
      'shiftTypeId',
    );
    const taken = takenElsewhereDetails(sent, given.others, given.vanCode);
    expect({ vans, people, sectors, types, taken, plan: atmCrewPlanIssues(sent) }).toEqual({
      vans: [],
      people: [],
      sectors: [],
      types: [],
      taken: { vans: [], people: [] },
      plan: [],
    });
  });
});

describe('computed, never written (SC-9)', () => {
  it('imports no repository, no model and no database driver', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'standing-projection.ts'),
      'utf8',
    );
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const path of imports) {
      expect(path, path).not.toMatch(/repository|\.model|mongoose|platform|infrastructure/);
    }
  });
});
