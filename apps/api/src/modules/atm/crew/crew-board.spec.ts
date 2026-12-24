// The ATM crew board's read (docs/12-planning/atm-crew-board.md §8.6), over the board's own seams —
// Fleet's and Operations' boundaries, the rows and the day head, the people, the availability and the
// stored links (all mocked; the branch list too, for the branch's name):
//   · the vans: the branch's Fleet roster vans first, in Fleet's code order, then every van a saved row
//     holds that is not one, in the order its first row was created — a van no longer an ATM van of
//     the branch still shown, `isAtmVan: false` (DA-14); each van's main and evening rows;
//   · `freeVans`: the branch's ATM vans neither on the roster nor held, with the workshop; a van whose
//     code and plate both name nothing counted, not listed (Round 32's rule);
//   · the day: tomorrow on the Cairo calendar by default; a past day is its record (`canPlan: false`);
//   · branch links (X-9): the rows of every branch filed as the board's are read (`filedAs`, target
//     first, answered for the save to send back), and only the board branch's own day head;
//   · §22.6 (ST-alone «يظهر لوحده زي الحركة»): a day no branch filed as the board's ever saved shows
//     the standing crew, projected — read in §22.6.3's order, each read only when the one before
//     leaves the day unsaved; a saved day, even emptied, answers `projection: null`.
// Every id, code and plate is invented.
import { Types } from 'mongoose';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { type AuthContext } from '../../../shared/types';
import { type FleetKindVehicle } from '../fleet-boundary';
import { type AtmStandingCrewDoc } from '../standing-crew/standing-crew.model';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';

const A = '64f500000000000000000001';
const L = '64f500000000000000000003'; // linked to A on the machines' pages
const ATM_OP = '64f5000000000000000000f1';
const TYPE = '64f5000000000000000000f9';
const V = (n: number) => `64f50000000000000000a${String(n).padStart(3, '0')}`;
const P = (n: number) => `64f50000000000000000c${String(n).padStart(3, '0')}`;

const van = (n: number, over: Partial<FleetKindVehicle> = {}): FleetKindVehicle => ({
  vehicleId: V(n),
  code: `ATM-T${String(n).padStart(2, '0')}`,
  plateNumber: `ص ت ${n}`,
  typeId: TYPE,
  branchId: A,
  operationId: ATM_OP,
  active: true,
  ...over,
});

let created = 0;
const doc = (over: Partial<AtmCrewAssignmentDoc>): AtmCrewAssignmentDoc => {
  created += 1;
  return {
    _id: new Types.ObjectId(),
    branchId: new Types.ObjectId(A),
    date: '2026-12-02',
    vehicleId: null,
    shift: 'morning',
    vanSlot: null,
    sectorId: null,
    direction: null,
    plannedTime: null,
    shiftTypeId: null,
    rowColour: null,
    leaderEmployeeId: null,
    specialist1EmployeeId: null,
    specialist2EmployeeId: null,
    pairToken: null,
    schemaVersion: 1,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdBy: null,
    updatedBy: null,
    createdAt: new Date(Date.UTC(2026, 10, 1, 8, created)),
    updatedAt: new Date(),
    __v: 0,
    ...over,
  };
};
const oid = (id: string) => new Types.ObjectId(id);

const seams = vi.hoisted(() => ({
  atmVans: vi.fn(),
  vanFacts: vi.fn(),
  dutyRowsOn: vi.fn(),
  vansInWorkshop: vi.fn(),
  liveForBranchDay: vi.fn(),
  dayHead: vi.fn(),
  liveForDate: vi.fn(),
  liveForVehicles: vi.fn(),
  people: vi.fn(),
  availability: vi.fn(),
  setting: vi.fn(),
}));

// «وقت نزول التشغيلة» (§25) — the one setting the board reads.
vi.mock('../../../platform/settings', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  settingsService: { resolve: seams.setting },
}));
vi.mock('../fleet-boundary', () => ({
  atmOperationIds: vi.fn(async () => [ATM_OP]),
  atmVans: seams.atmVans,
  vanFacts: seams.vanFacts,
  dutyRowsOn: seams.dutyRowsOn,
  vansInWorkshop: seams.vansInWorkshop,
  vehicleTypeNames: vi.fn(async () => new Map([[TYPE, { ar: 'فان تجريبي', en: 'SYN Van' }]])),
}));
vi.mock('../operations-boundary', () => ({
  activeAreaNames: vi.fn(async () => ['المعادي']),
  // The save's resolver, keeping every text as given.
  directionResolver: vi.fn(() => async (sent: string | null | undefined) => sent ?? null),
}));
vi.mock('../crew-lists/crew-lists.repository', () => {
  const none = { inOrder: vi.fn(async () => []) };
  return {
    atmCrewSectorRepository: none,
    atmCrewLineRepository: none,
    atmCrewTypeRepository: none,
  };
});
vi.mock('./crew-assignment.repository', () => ({
  atmCrewAssignmentRepository: {
    liveForBranchDay: seams.liveForBranchDay,
    dayHead: seams.dayHead,
    liveForDate: seams.liveForDate,
  },
}));
// The standing rows: a read and nothing else — any other call, a write included, fails the case.
vi.mock('../standing-crew/standing-crew.repository', () => ({
  atmStandingCrewRepository: { liveForVehicles: seams.liveForVehicles },
}));
vi.mock('./crew-people', () => ({ atmCrewPeople: seams.people }));
vi.mock('./crew-availability', () => ({ atmCrewAvailabilityOn: seams.availability }));
vi.mock('../../../platform/organization', () => ({
  branchService: {
    options: vi.fn(async () => [
      { id: A, code: '01', name: { ar: 'فرع تجريبي', en: 'SYN' }, parentId: null, catalogId: null },
      {
        id: L,
        code: '02',
        name: { ar: 'فرع مرتبط', en: 'SYN L' },
        parentId: null,
        catalogId: null,
      },
    ]),
  },
}));

const { atmCrewService } = await import('./crew.service');

const planner = (over: Partial<AuthContext> = {}): AuthContext => ({
  userId: '64f5000000000000000000aa',
  sessionId: 's',
  branchId: A,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: { 'atmCrew.view': 'branch', 'atmCrew.plan': 'branch' },
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
// 2026-12-01 10:00 in Cairo: today is 2026-12-01, tomorrow 2026-12-02.
const NOW = new Date('2026-12-01T08:00:00.000Z');

beforeEach(() => {
  created = 0;
  // The branch's ATM vans in Fleet's code order: 1, 2 and 3 on the roster's list, 4 free, 5 free
  // and unidentified (code and plate both name nothing), 6 free and in the workshop.
  seams.atmVans.mockReset();
  seams.atmVans.mockResolvedValue([
    van(1),
    van(2),
    van(3),
    van(4),
    van(5, { code: '0', plateNumber: '-' }),
    van(6),
  ]);
  seams.dutyRowsOn.mockReset();
  seams.dutyRowsOn.mockResolvedValue([
    { vehicleId: V(2), dutyAssignmentId: 'd2', driverEmployeeIds: [] },
    { vehicleId: V(1), dutyAssignmentId: 'd1', driverEmployeeIds: [] },
    // A roster van of another branch (not among the branch's ATM vans): not this board's.
    { vehicleId: V(99), dutyAssignmentId: 'd99', driverEmployeeIds: [] },
  ]);
  seams.vanFacts.mockReset();
  seams.vanFacts.mockImplementation(
    async (ids: string[]) =>
      new Map(
        [van(3), van(7, { operationId: null, code: 'OLD-07' })]
          .filter((v) => ids.includes(v.vehicleId))
          .map((v) => [v.vehicleId, v]),
      ),
  );
  seams.vansInWorkshop.mockReset();
  seams.vansInWorkshop.mockResolvedValue(new Set([V(6)]));
  seams.liveForBranchDay.mockReset();
  seams.liveForBranchDay.mockResolvedValue([]);
  seams.dayHead.mockReset();
  seams.dayHead.mockResolvedValue(null);
  seams.liveForDate.mockReset();
  seams.liveForDate.mockResolvedValue([]);
  seams.liveForVehicles.mockReset();
  seams.liveForVehicles.mockResolvedValue([]);
  seams.people.mockReset();
  seams.people.mockResolvedValue({ people: [], source: 'byName' });
  seams.availability.mockReset();
  seams.availability.mockResolvedValue(new Map());
  seams.setting.mockReset();
  seams.setting.mockResolvedValue({ time: null, dayBefore: true });
});

describe('the vans of the board (§8.6 steps 3–7)', () => {
  it('lists the roster vans first in Fleet’s code order, then the held vans in creation order', async () => {
    const evening1 = doc({ vehicleId: oid(V(1)), shift: 'evening', vanSlot: 'evening' });
    const held7 = doc({ vehicleId: oid(V(7)), leaderEmployeeId: oid(P(1)) }); // no longer an ATM van
    const held3 = doc({ vehicleId: oid(V(3)), shift: 'both', vanSlot: 'main' }); // off the roster
    const main1 = doc({ vehicleId: oid(V(1)), specialist1EmployeeId: oid(P(2)) });
    seams.liveForBranchDay.mockResolvedValue([evening1, held7, held3, main1]);

    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.vans.map((v) => [v.vehicleCode, v.onRoster, v.isAtmVan])).toEqual([
      ['ATM-T01', true, true],
      ['ATM-T02', true, true],
      ['OLD-07', false, false],
      ['ATM-T03', false, true],
    ]);
    const [first, second, , third] = board.vans;
    expect(first?.main?.id).toBe(String(main1._id));
    expect(first?.evening?.id).toBe(String(evening1._id));
    expect(second?.main).toBeNull();
    expect(second?.evening).toBeNull();
    expect(third?.main).toMatchObject({ id: String(held3._id), shift: 'both' });
    // The people the rows seat are named, in or out of the crew.
    expect(seams.people).toHaveBeenCalledWith(A, [P(1), P(2)]);
  });

  it('offers the branch’s free ATM vans, the workshop marked, the unidentified counted', async () => {
    seams.liveForBranchDay.mockResolvedValue([doc({ vehicleId: oid(V(3)) })]);
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.freeVans.map((v) => [v.vehicleCode, v.inWorkshop])).toEqual([
      ['ATM-T04', false],
      ['ATM-T06', true],
    ]);
    expect(board.unidentifiedVehicles).toBe(1);
    expect(board.workshopVehicleIds).toEqual([V(6)]);
  });

  it('names an uncoded van by its plate and type', async () => {
    seams.atmVans.mockResolvedValue([van(4, { code: '00', plateNumber: 'ن ق ل 12' })]);
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.freeVans[0]?.uncoded).toEqual({
      plateNumber: 'ن ق ل 12',
      typeName: { ar: 'فان تجريبي', en: 'SYN Van' },
    });
  });

  it('lists the rows without a van in creation order', async () => {
    const first = doc({ plannedTime: '08:00' });
    const second = doc({ shift: 'evening' });
    seams.liveForBranchDay.mockResolvedValue([first, second]);
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.vehiclelessRows.map((row) => row.id)).toEqual([
      String(first._id),
      String(second._id),
    ]);
  });
});

describe('the day (DA-1, DA-23)', () => {
  it('opens on tomorrow by the Cairo calendar, and plans it', async () => {
    const board = await atmCrewService.board({ branchId: A }, planner(), NOW);
    expect(board.date).toBe('2026-12-02');
    expect(board.today).toBe('2026-12-01T00:00:00.000Z');
    expect(board.past).toBe(false);
    expect(board.canPlan).toBe(true);
  });

  it('reads a past day as its record: past, and nobody plans it', async () => {
    const board = await atmCrewService.board({ branchId: A, date: '2026-11-30' }, planner(), NOW);
    expect(board.past).toBe(true);
    expect(board.canPlan).toBe(false);
  });

  it('answers canPlan false to a viewer', async () => {
    const viewer = planner({ permissions: { 'atmCrew.view': 'branch' } });
    expect((await atmCrewService.board({ branchId: A }, viewer, NOW)).canPlan).toBe(false);
  });
});

describe('one branch, whatever ATM’s branch links say (atm-crew-lists.md CL-1)', () => {
  it('reads the branch’s own rows, head and vans, and answers it alone in filedAs', async () => {
    seams.dayHead.mockResolvedValue({ version: 4 });
    const own = doc({ branchId: oid(L), plannedTime: '09:00' });
    seams.liveForBranchDay.mockResolvedValue([own]);
    const board = await atmCrewService.board(
      { branchId: L, date: '2026-12-02' },
      planner({ branchId: L }),
      NOW,
    );
    expect(board.branch.id).toBe(L);
    expect(board.filedAs).toEqual([L]);
    expect(seams.liveForBranchDay).toHaveBeenCalledWith(L, '2026-12-02');
    expect(seams.dayHead).toHaveBeenCalledWith(L, '2026-12-02');
    expect(seams.atmVans).toHaveBeenCalledWith([L], [ATM_OP]);
    expect(board.vehiclelessRows.map((row) => row.id)).toEqual([String(own._id)]);
  });
});

describe('the standing crew on an unsaved day (§22.6, SC-8, SC-9)', () => {
  const standing = (n: number, over: Partial<AtmStandingCrewDoc> = {}): AtmStandingCrewDoc => {
    created += 1;
    return {
      _id: new Types.ObjectId(),
      vehicleId: oid(V(n)),
      shift: 'morning',
      vanSlot: 'main',
      sectorId: null,
      direction: null,
      plannedTime: null,
      shiftTypeId: null,
      rowColour: null,
      leaderEmployeeId: null,
      specialist1EmployeeId: null,
      specialist2EmployeeId: null,
      schemaVersion: 1,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdBy: null,
      updatedBy: null,
      createdAt: new Date(Date.UTC(2026, 10, 1, 8, created)),
      updatedAt: new Date(),
      __v: 0,
      ...over,
    };
  };

  it('answers projection null on a day nobody planned and nothing is standing — one head read', async () => {
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.projection).toBeNull();
    expect(seams.liveForVehicles).toHaveBeenCalledWith(
      [V(1), V(2), V(3), V(4), V(5), V(6)],
      'first',
    );
    expect(seams.liveForDate).not.toHaveBeenCalled();
    expect(seams.dayHead).toHaveBeenCalledTimes(1);
  });

  it('answers projection null on a day with a head, and reads no standing row', async () => {
    seams.dayHead.mockResolvedValue({ version: 2 });
    seams.liveForVehicles.mockResolvedValue([standing(1)]);
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.projection).toBeNull();
    expect(seams.liveForVehicles).not.toHaveBeenCalled();
  });

  it('projects the standing rows onto a day with no head and no row, version 0', async () => {
    seams.liveForVehicles.mockResolvedValue([
      standing(4, { plannedTime: '07:00', rowColour: 'sky', leaderEmployeeId: oid(P(1)) }),
      standing(1, { shift: 'evening', vanSlot: 'evening', specialist1EmployeeId: oid(P(2)) }),
      standing(1, { direction: 'المعادي' }),
    ]);
    seams.people.mockResolvedValue({
      people: [P(1), P(2)].map((employeeId) => ({
        employeeId,
        code: employeeId.slice(-3),
        fullNameAr: 'شخص تجريبي',
        status: 'active',
        jobTitle: null,
        phone: null,
        branchId: A,
        role: 'specialist',
        roleRecorded: true,
        inCrew: true,
      })),
      source: 'byName',
    });
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.version).toBe(0);
    // Fleet's code order, main before evening; the colour carried, no pair token.
    expect(board.projection?.rows.map((r) => [r.vehicleId, r.shift])).toEqual([
      [V(1), 'morning'],
      [V(1), 'evening'],
      [V(4), 'morning'],
    ]);
    expect(board.projection?.rows[2]).toMatchObject({ rowColour: 'sky', plannedTime: '07:00' });
    expect(board.projection?.rows[2]).not.toHaveProperty('pairToken');
    expect(board.projection?.leftOff).toEqual([]);
    // V4 is off the roster: brought on as an off-roster van, no longer free (SC-11).
    expect(board.vans.map((v) => [v.vehicleCode, v.onRoster, v.isAtmVan])).toEqual([
      ['ATM-T01', true, true],
      ['ATM-T02', true, true],
      ['ATM-T04', false, true],
    ]);
    expect(board.freeVans.map((v) => v.vehicleCode)).toEqual(['ATM-T03', 'ATM-T06']);
    expect(seams.people).toHaveBeenCalledWith(A, [P(1), P(2)]);
    expect(seams.liveForDate).toHaveBeenCalledWith('2026-12-02');
    expect(seams.dayHead).toHaveBeenCalledTimes(1);
  });

  it('answers projection null when the day has rows', async () => {
    seams.liveForBranchDay.mockResolvedValue([doc({ plannedTime: '09:00' })]);
    seams.liveForVehicles.mockResolvedValue([standing(1)]);
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.projection).toBeNull();
    expect(seams.liveForVehicles).not.toHaveBeenCalled();
  });
});

describe('when the day goes out to its crew (§25)', () => {
  it('answers the branch’s own time and what it means for the day', async () => {
    seams.setting.mockResolvedValue({ time: '20:30', dayBefore: true });
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    // 20:30 in Cairo on the evening before — 18:30Z in winter.
    expect(board.release).toEqual({
      time: '20:30',
      dayBefore: true,
      dueAt: '2026-12-01T18:30:00.000Z',
      releasedAt: null,
    });
    expect(seams.setting).toHaveBeenCalledWith('atm.crewRelease', { userId: null, branchId: A });
  });

  it('answers when a day went out, whatever became of the time since', async () => {
    seams.dayHead.mockResolvedValue({ version: 2, releasedAt: new Date('2026-12-01T18:30:12Z') });
    const board = await atmCrewService.board({ branchId: A, date: '2026-12-02' }, planner(), NOW);
    expect(board.release).toEqual({
      time: null,
      dayBefore: true,
      dueAt: null,
      releasedAt: '2026-12-01T18:30:12.000Z',
    });
  });
});
