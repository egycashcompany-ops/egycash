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
//     first, answered for the save to send back), and only the board branch's own day head.
// Every id, code and plate is invented.
import { Types } from 'mongoose';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { type AuthContext } from '../../../shared/types';
import { type FleetKindVehicle } from '../fleet-boundary';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';

const A = '64f500000000000000000001';
const L = '64f500000000000000000003'; // works as A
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
  dayVersion: vi.fn(),
  people: vi.fn(),
  availability: vi.fn(),
  links: new Map<string, string>(),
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
  sectorsInOrder: vi.fn(async () => []),
  shiftTypesInOrder: vi.fn(async () => []),
  sectorsByIds: vi.fn(async () => []),
  shiftTypesByIds: vi.fn(async () => []),
  directionResolver: vi.fn(),
}));
vi.mock('./crew-assignment.repository', () => ({
  atmCrewAssignmentRepository: {
    liveForBranchDay: seams.liveForBranchDay,
    dayVersion: seams.dayVersion,
  },
}));
vi.mock('./crew-people', () => ({ atmCrewPeople: seams.people }));
vi.mock('./crew-availability', () => ({ atmCrewAvailabilityOn: seams.availability }));
vi.mock('../shared/atm-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadAtmBranchLinks: vi.fn(async () => seams.links),
}));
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
  seams.links = new Map();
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
  seams.dayVersion.mockReset();
  seams.dayVersion.mockResolvedValue(0);
  seams.people.mockReset();
  seams.people.mockResolvedValue({ people: [], source: 'byName' });
  seams.availability.mockReset();
  seams.availability.mockResolvedValue(new Map());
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
    expect(seams.people).toHaveBeenCalledWith(A, [P(1), P(2)], expect.any(Map));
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

describe('branch links (X-9, re-run Z1)', () => {
  it('reads every branch filed as the board’s, the board branch’s own head, and answers filedAs', async () => {
    seams.links = new Map([[L, A]]);
    seams.dayVersion.mockResolvedValue(4);
    const fromSource = doc({ branchId: oid(L), plannedTime: '09:00' });
    seams.liveForBranchDay.mockResolvedValue([fromSource]);

    // Asked for the source, the board is its target's.
    const board = await atmCrewService.board({ branchId: L, date: '2026-12-02' }, planner(), NOW);
    expect(board.branch.id).toBe(A);
    expect(board.filedAs).toEqual([A, L]);
    expect(seams.liveForBranchDay).toHaveBeenCalledWith([A, L], '2026-12-02');
    expect(seams.dayVersion).toHaveBeenCalledWith(A, '2026-12-02');
    expect(seams.dayVersion).toHaveBeenCalledTimes(1);
    expect(board.version).toBe(4);
    expect(seams.atmVans).toHaveBeenCalledWith([A, L], [ATM_OP]);
    expect(board.vehiclelessRows.map((row) => row.id)).toEqual([String(fromSource._id)]);
  });
});
