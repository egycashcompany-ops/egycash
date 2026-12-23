// The ATM crew save's checks, pure (docs/12-planning/atm-crew-board.md §8.7 steps 3–6 and 9):
//   · only what a save NEWLY places is asked the van, person and catalog rules — a van or person a
//     saved row already holds where it is stays (a kept leader in a specialist slot after his role
//     changed, a kept person who is away today, a kept archived sector or type); a person moved to
//     another row or another slot is newly placed there;
//   · each refusal names its row and box, and its detail code says why;
//   · another branch's row holding the van in that slot, or the person in a clashing shift, is named;
//   · a van's slot goes from one row of a save to another whatever the order they are written in.
// Facts are passed in; nothing is read. Every id is invented.
import { type SaveAtmCrewRow } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  AtmVanSlots,
  catalogRefusalDetails,
  newlyChosen,
  newlyPlacedPeople,
  newlyPlacedVans,
  personRefusalDetails,
  takenElsewhereDetails,
  unknownRowDetails,
  vanRefusalDetails,
  type AtmSavedRow,
} from './crew-plan-checks';

const A = '64f400000000000000000001';
const L = '64f400000000000000000003';
const B = '64f400000000000000000002';
const ATM_OP = '64f4000000000000000000f1';
const CASH_OP = '64f4000000000000000000f2';
const V1 = '64f4000000000000000000a1';
const V2 = '64f4000000000000000000a2';
const V3 = '64f4000000000000000000a3';
const P1 = '64f4000000000000000000c1';
const P2 = '64f4000000000000000000c2';
const P3 = '64f4000000000000000000c3';
const R1 = '64f4000000000000000000d1';
const R2 = '64f4000000000000000000d2';
const S1 = '64f4000000000000000000e1';
const T1 = '64f4000000000000000000e2';

const row = (over: Partial<SaveAtmCrewRow> = {}): SaveAtmCrewRow => ({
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
  ...over,
});
const saved = (over: Partial<AtmSavedRow> & { id: string }): AtmSavedRow => ({
  vehicleId: null,
  shift: 'morning',
  sectorId: null,
  shiftTypeId: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  ...over,
});
const savedMap = (...rows: AtmSavedRow[]) => new Map(rows.map((r) => [r.id, r]));

describe('step 3 — every id names a saved row of this board', () => {
  it('names an id the board does not hold, at its row', () => {
    expect(
      unknownRowDetails([row({ id: R1 }), row({ id: R2 }), row()], savedMap(saved({ id: R1 }))),
    ).toEqual([{ field: 'body.rows.1.id', code: 'UNKNOWN_ROW', message: R2 }]);
  });
});

describe('newly placed — vans', () => {
  const before = savedMap(saved({ id: R1, vehicleId: V1 }), saved({ id: R2 }));

  it('a van a row keeps is not newly placed; a new row’s van, or a van a row takes, is', () => {
    expect(
      newlyPlacedVans(
        [
          row({ id: R1, vehicleId: V1 }), // kept
          row({ id: R2, vehicleId: V2 }), // a van-less row takes V2
          row({ vehicleId: V3 }), // a new row
          row(), // no van
        ],
        before,
      ),
    ).toEqual([
      { index: 1, vehicleId: V2 },
      { index: 2, vehicleId: V3 },
    ]);
  });

  it('a van moved to another saved row is newly placed there', () => {
    expect(
      newlyPlacedVans([row({ id: R1, vehicleId: null }), row({ id: R2, vehicleId: V1 })], before),
    ).toEqual([{ index: 1, vehicleId: V1 }]);
  });
});

describe('newly placed — people', () => {
  const before = savedMap(
    saved({ id: R1, leaderEmployeeId: P1, specialist1EmployeeId: P2 }),
    saved({ id: R2, specialist2EmployeeId: P3 }),
  );

  it('a person kept in his slot is not; a new row’s people, or a moved person, are', () => {
    expect(
      newlyPlacedPeople(
        [
          row({ id: R1, leaderEmployeeId: P1 }), // P1 kept; P2 taken off
          row({ id: R2, leaderEmployeeId: P2, specialist2EmployeeId: P3 }), // P2 moved rows, P3 kept
          row({ specialist1EmployeeId: P1 }), // a new row (an evening row, say)
        ],
        before,
      ),
    ).toEqual([
      { index: 1, field: 'leaderEmployeeId', slot: 'leader', employeeId: P2 },
      { index: 2, field: 'specialist1EmployeeId', slot: 'specialist1', employeeId: P1 },
    ]);
  });

  it('a person moved to another slot of his own row is newly placed in it', () => {
    expect(newlyPlacedPeople([row({ id: R1, specialist2EmployeeId: P1 })], before)).toEqual([
      { index: 0, field: 'specialist2EmployeeId', slot: 'specialist2', employeeId: P1 },
    ]);
  });
});

describe('step 4 — the vans newly placed (ATM_CREW_VEHICLE_REFUSED)', () => {
  const facts = {
    vans: new Map([
      [V1, { code: 'ATM-T01', active: false, operationId: ATM_OP, branchId: A }],
      [V2, { code: 'CIT-T01', active: true, operationId: CASH_OP, branchId: A }],
      [V3, { code: 'ATM-T05', active: true, operationId: ATM_OP, branchId: B }],
      [
        '64f4000000000000000000a4',
        { code: 'ATM-T04', active: true, operationId: ATM_OP, branchId: L },
      ],
      [
        '64f4000000000000000000a5',
        { code: 'ATM-T03', active: true, operationId: ATM_OP, branchId: A },
      ],
      [
        '64f4000000000000000000a6',
        { code: 'ATM-T02', active: true, operationId: ATM_OP, branchId: A },
      ],
    ]),
    atmOperationIds: new Set([ATM_OP]),
    branchId: A,
    onRoster: new Set(['64f4000000000000000000a6']),
    inWorkshop: new Set(['64f4000000000000000000a5', '64f4000000000000000000a6']),
  };

  it('answers each detail code, one per row, named by the van’s code', () => {
    const unknown = '64f4000000000000000000a9';
    expect(
      vanRefusalDetails(
        [
          { index: 0, vehicleId: V1 },
          { index: 1, vehicleId: V2 },
          { index: 2, vehicleId: V3 },
          { index: 3, vehicleId: '64f4000000000000000000a5' },
          { index: 4, vehicleId: unknown },
        ],
        facts,
      ),
    ).toEqual([
      { field: 'body.rows.0.vehicleId', code: 'NOT_ACTIVE', message: 'ATM-T01' },
      { field: 'body.rows.1.vehicleId', code: 'NOT_ATM', message: 'CIT-T01' },
      { field: 'body.rows.2.vehicleId', code: 'OTHER_BRANCH', message: 'ATM-T05' },
      { field: 'body.rows.3.vehicleId', code: 'IN_WORKSHOP', message: 'ATM-T03' },
      // Fleet holds no car with that id: NOT_ACTIVE, named by the id (as on the CIT board).
      { field: 'body.rows.4.vehicleId', code: 'NOT_ACTIVE', message: unknown },
    ]);
  });

  it('refuses the van of a branch ATM links to this one (CL-1); takes a roster van the workshop holds (the CIT rule)', () => {
    expect(
      vanRefusalDetails(
        [
          { index: 0, vehicleId: '64f4000000000000000000a4' },
          { index: 1, vehicleId: '64f4000000000000000000a6' },
        ],
        facts,
      ),
    ).toEqual([{ field: 'body.rows.0.vehicleId', code: 'OTHER_BRANCH', message: 'ATM-T04' }]);
  });
});

describe('step 5 — the people newly placed (ATM_CREW_PERSON_REFUSED)', () => {
  // `roleRecorded`: set on «القادة والأخصائيون» — every one of them but P4 (§20). P5 and P6 are
  // reserves («احتياطي», §21).
  const P4 = '64f4000000000000000000c7';
  const P5 = '64f4000000000000000000c8';
  const P6 = '64f4000000000000000000ca';
  const person = (
    status: string,
    inCrew: boolean,
    role: 'leader' | 'specialist' | 'reserve',
    roleRecorded = true,
  ) => ({
    status,
    inCrew,
    role,
    roleRecorded,
  });
  const people = new Map([
    [P1, person('active', true, 'leader')],
    [P2, person('active', true, 'specialist')],
    [P3, person('active', false, 'specialist')],
    ['64f4000000000000000000c4', person('exited', false, 'specialist')],
    ['64f4000000000000000000c5', person('active', true, 'specialist')],
    ['64f4000000000000000000c6', person('active', true, 'specialist')],
    [P4, person('active', true, 'specialist', false)],
    [P5, person('active', true, 'reserve')],
    // A reserve not recorded cannot exist (no row = specialist, D7); an unrecorded one away today
    // keeps the order of the checks honest.
    [P6, person('active', true, 'reserve')],
  ]);
  const away = new Map([
    ['64f4000000000000000000c5', 'absent' as const],
    ['64f4000000000000000000c6', 'onLeave' as const],
  ]);
  const at = (
    index: number,
    slot: 'leader' | 'specialist1' | 'specialist2',
    employeeId: string,
  ) => ({
    index,
    slot,
    field: `${slot === 'leader' ? 'leader' : slot}EmployeeId` as
      'leaderEmployeeId' | 'specialist1EmployeeId' | 'specialist2EmployeeId',
    employeeId,
  });

  it('answers each detail code, named by the person', () => {
    const nobody = '64f4000000000000000000c9';
    expect(
      personRefusalDetails(
        [
          at(0, 'specialist1', P3),
          at(1, 'leader', nobody),
          at(2, 'leader', '64f4000000000000000000c4'),
          at(3, 'specialist1', '64f4000000000000000000c5'),
          at(4, 'specialist2', '64f4000000000000000000c6'),
          at(5, 'specialist1', P1),
        ],
        people,
        away,
      ),
    ).toEqual([
      { field: 'body.rows.0.specialist1EmployeeId', code: 'NOT_CREW', message: P3 },
      { field: 'body.rows.1.leaderEmployeeId', code: 'NOT_CREW', message: nobody },
      {
        field: 'body.rows.2.leaderEmployeeId',
        code: 'EXITED',
        message: '64f4000000000000000000c4',
      },
      {
        field: 'body.rows.3.specialist1EmployeeId',
        code: 'ABSENT',
        message: '64f4000000000000000000c5',
      },
      {
        field: 'body.rows.4.specialist2EmployeeId',
        code: 'ON_LEAVE',
        message: '64f4000000000000000000c6',
      },
      { field: 'body.rows.5.specialist1EmployeeId', code: 'WRONG_SLOT', message: P1 },
    ]);
  });

  it('lets a recorded specialist lead (B2), and sit in a specialist slot', () => {
    expect(
      personRefusalDetails([at(0, 'leader', P2), at(1, 'specialist2', P2)], people, away),
    ).toEqual([]);
  });

  // §20 — the owner, 2026-12-06: «الصراف الالى … هيعلم على الناس بس اللى عنده ان يكون قائد او
  // اخصائى». D7 reads him as a specialist, but the board offers nobody whose role is not recorded on
  // «القادة والأخصائيون», and no slot takes him newly.
  it('refuses somebody of the crew whose role is not recorded, in every slot (`NO_ROLE`)', () => {
    expect(
      personRefusalDetails(
        [at(0, 'leader', P4), at(1, 'specialist1', P4), at(2, 'specialist2', P4)],
        people,
        away,
      ),
    ).toEqual([
      { field: 'body.rows.0.leaderEmployeeId', code: 'NO_ROLE', message: P4 },
      { field: 'body.rows.1.specialist1EmployeeId', code: 'NO_ROLE', message: P4 },
      { field: 'body.rows.2.specialist2EmployeeId', code: 'NO_ROLE', message: P4 },
    ]);
  });

  // §21 (RT-7, RT-9) — «خانة القائد بس»: a reserve takes the leader's slot only, and a specialist's
  // slot refuses him newly placed in words that name him a reserve (`RESERVE_SLOT`).
  it('refuses a reserve newly in «أخصائي 1» and «أخصائي 2» (`RESERVE_SLOT`), takes him in «القائد»', () => {
    expect(
      personRefusalDetails(
        [at(0, 'specialist1', P5), at(1, 'specialist2', P5), at(2, 'leader', P5)],
        people,
        away,
      ),
    ).toEqual([
      { field: 'body.rows.0.specialist1EmployeeId', code: 'RESERVE_SLOT', message: P5 },
      { field: 'body.rows.1.specialist2EmployeeId', code: 'RESERVE_SLOT', message: P5 },
    ]);
  });

  it('keeps the order: away before the slot; a leader still `WRONG_SLOT`', () => {
    expect(
      personRefusalDetails(
        [at(0, 'specialist1', P6), at(1, 'specialist1', P1), at(2, 'specialist1', P4)],
        people,
        new Map([[P6, 'absent' as const]]),
      ),
    ).toEqual([
      { field: 'body.rows.0.specialist1EmployeeId', code: 'ABSENT', message: P6 },
      { field: 'body.rows.1.specialist1EmployeeId', code: 'WRONG_SLOT', message: P1 },
      // `NO_ROLE` still before the slot.
      { field: 'body.rows.2.specialist1EmployeeId', code: 'NO_ROLE', message: P4 },
    ]);
  });

  it('asks nothing of a reserve held in a specialist’s slot (§10.10’s held seat)', () => {
    const before = savedMap(saved({ id: R1, specialist1EmployeeId: P5 }));
    const placed = newlyPlacedPeople([row({ id: R1, specialist1EmployeeId: P5 })], before);
    expect(placed).toEqual([]);
    expect(personRefusalDetails(placed, people, away)).toEqual([]);
  });

  it('asks nothing of a kept seat: a leader kept in a specialist slot, a kept person away today', () => {
    const before = savedMap(
      saved({
        id: R1,
        specialist1EmployeeId: P1,
        specialist2EmployeeId: '64f4000000000000000000c5',
      }),
    );
    const placed = newlyPlacedPeople(
      [
        row({
          id: R1,
          specialist1EmployeeId: P1,
          specialist2EmployeeId: '64f4000000000000000000c5',
        }),
      ],
      before,
    );
    expect(placed).toEqual([]);
    expect(personRefusalDetails(placed, people, away)).toEqual([]);
  });
});

describe('step 6 — a sector or type newly chosen must be live and active', () => {
  const before = savedMap(saved({ id: R1, sectorId: S1, shiftTypeId: T1 }));

  it('asks nothing of a kept archived sector or type', () => {
    const rows = [row({ id: R1, sectorId: S1, shiftTypeId: T1 })];
    expect(newlyChosen(rows, before, 'sectorId')).toEqual([]);
    expect(newlyChosen(rows, before, 'shiftTypeId')).toEqual([]);
  });

  it('refuses an archived or unknown one newly chosen, at its row and box', () => {
    const rows = [
      row({ sectorId: S1 }),
      row({ id: R1, shiftTypeId: null, sectorId: null }),
      row({ shiftTypeId: T1 }),
    ];
    const sectors = newlyChosen(rows, before, 'sectorId');
    expect(sectors).toEqual([{ index: 0, id: S1 }]);
    expect(catalogRefusalDetails(sectors, new Map([[S1, false]]), 'sectorId')).toEqual([
      { field: 'body.rows.0.sectorId', code: 'NOT_ACTIVE', message: S1 },
    ]);
    expect(catalogRefusalDetails(sectors, new Map([[S1, true]]), 'sectorId')).toEqual([]);
    const types = newlyChosen(rows, before, 'shiftTypeId');
    expect(types).toEqual([{ index: 2, id: T1 }]);
    expect(catalogRefusalDetails(types, new Map(), 'shiftTypeId')).toEqual([
      { field: 'body.rows.2.shiftTypeId', code: 'NOT_ACTIVE', message: T1 },
    ]);
  });
});

describe('step 9 — another branch’s rows of the date (DA-18)', () => {
  const others = [
    saved({ id: R1, vehicleId: V1, shift: 'morning', leaderEmployeeId: P1 }),
    saved({ id: R2, vehicleId: null, shift: 'evening', specialist1EmployeeId: P2 }),
  ];
  const code = (id: string) => (id === V1 ? 'ATM-T01' : id);

  it('names a van another branch holds in that slot, and a person it seats in a clashing shift', () => {
    expect(
      takenElsewhereDetails(
        [
          row({ vehicleId: V1, shift: 'both' }), // V1's main slot
          row({ vehicleId: V1, shift: 'evening', leaderEmployeeId: P1 }), // its evening slot: free; P1 works mornings there
          row({ shift: 'both', specialist2EmployeeId: P2 }), // P2 works evenings there
        ],
        others,
        code,
      ),
    ).toEqual({
      vans: [{ field: 'body.rows.0.vehicleId', code: 'TAKEN', message: 'ATM-T01' }],
      people: [{ field: 'body.rows.2.specialist2EmployeeId', code: 'TAKEN', message: P2 }],
    });
  });

  it('takes the same person in the other shift', () => {
    expect(
      takenElsewhereDetails([row({ shift: 'morning', leaderEmployeeId: P2 })], others, code),
    ).toEqual({ vans: [], people: [] });
  });
});

describe('step 10 — a van’s slot handed from one row of the save to another (2026-12-23)', () => {
  it('names the row still in the slot a row takes — once, and never itself', () => {
    const slots = new AtmVanSlots([
      saved({ id: R1, vehicleId: V1, shift: 'morning' }),
      saved({ id: R2, vehicleId: V1, shift: 'evening' }),
    ]);
    // The two exchange their shifts: the first written finds the other, which then finds nobody.
    expect(slots.take(R1, { vehicleId: V1, shift: 'evening' })).toBe(R2);
    expect(slots.take(R2, { vehicleId: V1, shift: 'both' })).toBeNull();
  });

  it('a row that keeps its slot, or takes a free one, or has no van, finds nobody', () => {
    const slots = new AtmVanSlots([
      saved({ id: R1, vehicleId: V1, shift: 'morning' }),
      saved({ id: R2, vehicleId: null, shift: 'morning' }),
    ]);
    expect(slots.take(R1, { vehicleId: V1, shift: 'both' })).toBeNull();
    expect(slots.take(R2, { vehicleId: V2, shift: 'morning' })).toBeNull();
    expect(slots.take(R1, { vehicleId: null, shift: 'evening' })).toBeNull();
    // V1's slot was left: the next row to take it finds nobody.
    expect(slots.take(R2, { vehicleId: V1, shift: 'morning' })).toBeNull();
  });
});
