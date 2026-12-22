// «حدد السائق» and the narrow list — the rules, without a database (owner, 2026-12-14, B1–B5, and
// 2026-12-21, R2–R4).
//
// «مخالفات السائقين المجهول بس او اللى كان مجهول وهو عدله وميقدرش يعمل اى اكشن غير انه يغير اسمه
// السواق من مجهول لاى اسم». Pinned here: the dialog lists only the drivers of the car's branch; the
// narrow list's clause is ANDed with whatever the client asked; the naming write is one atomic
// «still unknown at this version» write that touches nothing else; the service answers 404, 409 or
// 400 in the cases the owner named; and a full edit that changes the driver clears the naming.
// Against a real database: `tests/integration/fleet-violation-naming.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH, ErrorCodes } from '@ecms/contracts';
import { type DirectoryEmployee } from '../../../platform/directory';
import { toViolationDto } from '../fleet.mappers';
import { driverChoicesFor, nameableFineIds, namedDriverNames } from './violation-naming';
import { FleetViolationModel, type FleetViolationDoc } from './violation.model';
import { fleetViolationRepository, unknownDriverClause } from './violation.repository';

const roster = vi.hoisted(() => ({ current: [] as unknown[] }));
const branchOfCar = vi.hoisted(() => ({ current: new Map<string, string | null>() }));
const signals = vi.hoisted(() => ({ calls: [] as [string, string][] }));

vi.mock('../driver-profiles/driving-seat-roster', () => ({
  drivingSeatRoster: vi.fn(async () => roster.current),
  drivingSeatEmployeeIds: vi.fn(async () =>
    (roster.current as DirectoryEmployee[]).map((e) => e.employeeId),
  ),
}));
vi.mock('../fleet-reach', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  carBranches: vi.fn(
    async (ids: readonly string[]) =>
      new Map(ids.map((id) => [id, branchOfCar.current.get(id) ?? null])),
  ),
}));
vi.mock('./violation-signals', () => ({
  signalViolationNaming: vi.fn(async (branchId: string, id: string) => {
    signals.calls.push([branchId, id]);
  }),
}));
vi.mock('../../../platform/audit', () => ({ auditService: { record: vi.fn(async () => {}) } }));

const { fleetViolationService } = await import('./violation.service');
const { auditService } = await import('../../../platform/audit');

const HERE = dirname(fileURLToPath(import.meta.url));
const BRANCH_A = '650000000000000000000a01';
const BRANCH_B = '650000000000000000000b01';
const CAR_A = '650000000000000000000c01';
const CAR_B = '650000000000000000000c02';
const ME = '650000000000000000000e01';
const SOMEONE = '650000000000000000000e02';

const employee = (
  id: string,
  fullNameAr: string,
  branchId: string | null,
  status: DirectoryEmployee['status'] = 'active',
): DirectoryEmployee =>
  ({
    employeeId: id,
    code: `E-${id.slice(-3)}`,
    fullNameAr,
    status,
    branchId,
    departmentId: null,
    phone: null,
    governorate: null,
    hiredAt: null,
  }) as unknown as DirectoryEmployee;

const DRIVER_A1 = employee('650000000000000000000d01', 'سامي الوردي', BRANCH_A);
const DRIVER_A2 = employee('650000000000000000000d02', 'أيمن الصافي', BRANCH_A, 'exited');
const DRIVER_B1 = employee('650000000000000000000d03', 'نادر الهادي', BRANCH_B);

const fine = (over: Partial<FleetViolationDoc> = {}): FleetViolationDoc =>
  ({
    _id: new Types.ObjectId(),
    kind: 'driver',
    vehicleId: new Types.ObjectId(CAR_A),
    vehicleCode: null,
    violationTypeId: new Types.ObjectId(),
    amount: 20,
    year: null,
    count: null,
    unitValue: null,
    date: new Date('2026-12-03T00:00:00.000Z'),
    filedYear: null,
    homeVehicleId: null,
    driverEmployeeId: null,
    driverName: 'مجهول',
    collected: false,
    fromOldBook: false,
    isDeleted: false,
    __v: 0,
    createdAt: new Date('2026-12-03T00:00:00.000Z'),
    updatedAt: new Date('2026-12-03T00:00:00.000Z'),
    ...over,
  }) as unknown as FleetViolationDoc;

afterEach(() => vi.resetAllMocks().restoreAllMocks());
beforeEach(() => {
  roster.current = [DRIVER_A1, DRIVER_A2, DRIVER_B1];
  branchOfCar.current = new Map([
    [CAR_A, BRANCH_A],
    [CAR_B, BRANCH_B],
  ]);
  signals.calls = [];
  vi.mocked(auditService.record).mockClear();
});

describe('the dialog lists the drivers of the car’s branch only (B3)', () => {
  it('keeps that branch, the departed included, by name', () => {
    expect(driverChoicesFor([DRIVER_B1, DRIVER_A1, DRIVER_A2], BRANCH_A)).toEqual([
      {
        employeeId: DRIVER_A2.employeeId,
        code: DRIVER_A2.code,
        fullNameAr: 'أيمن الصافي',
        exited: true,
      },
      {
        employeeId: DRIVER_A1.employeeId,
        code: DRIVER_A1.code,
        fullNameAr: 'سامي الوردي',
        exited: false,
      },
    ]);
  });

  it('lists nobody for a branch with no drivers, and never a driver with no branch', () => {
    expect(
      driverChoicesFor([DRIVER_A1, employee('650000000000000000000d09', 'منير', null)], BRANCH_B),
    ).toEqual([]);
  });

  it('names the drivers he named, from the roster, by employee id', () => {
    const names = namedDriverNames(
      [fine({ driverEmployeeId: new Types.ObjectId(DRIVER_A1.employeeId) }), fine()],
      [DRIVER_A1, DRIVER_B1],
    );
    expect([...names.entries()]).toEqual([
      [DRIVER_A1.employeeId, { fullNameAr: 'سامي الوردي', code: DRIVER_A1.code }],
    ]);
  });
});

describe('the narrow list’s clause (R3)', () => {
  const pattern = (): RegExp =>
    ((unknownDriverClause() as { $or: { driverName: unknown }[] }).$or[1]?.driverName ??
      /$^/) as RegExp;

  it('is «مجهول» by `isUnknownFleetDriver`’s rule — the word or no name, never a book’s name', () => {
    expect(pattern().test('مجهول')).toBe(true);
    expect(pattern().test(' مجهول ')).toBe(true);
    expect(pattern().test('')).toBe(true);
    // «اسم غير مربوط»: a name the old book wrote that HR has no employee for — not unknown.
    expect(pattern().test('سالم المنسي')).toBe(false);
    expect(unknownDriverClause()).toMatchObject({ driverEmployeeId: null });
  });

  it('ANDs the drivers’ half and «مجهول»-or-named-by-him onto whatever was asked', () => {
    const filter = fleetViolationRepository.violationFilter({ narrowFor: ME }) as {
      $and: Record<string, unknown>[];
    };
    expect(filter.$and).toContainEqual({ kind: 'driver' });
    const either = filter.$and.find((clause) => '$or' in clause) as { $or: unknown[] };
    expect(either.$or).toEqual([unknownDriverClause(), { driverNamedBy: new Types.ObjectId(ME) }]);
  });

  it('cannot be widened by the client: a company query still carries the drivers’ half', () => {
    const filter = fleetViolationRepository.violationFilter({ kind: 'vehicle', narrowFor: ME }) as {
      $and: Record<string, unknown>[];
    };
    expect(filter.$and).toContainEqual({ kind: 'vehicle' });
    expect(filter.$and).toContainEqual({ kind: 'driver' });
  });

  it('adds nothing for an organization-wide reader', () => {
    expect(fleetViolationRepository.violationFilter({})).toEqual({});
  });
});

describe('the naming write is one atomic «still unknown at this version» write (B3, B4)', () => {
  const spyWrite = (result: FleetViolationDoc | null) =>
    vi.spyOn(FleetViolationModel, 'findOneAndUpdate').mockReturnValue({
      lean: () => ({ exec: async () => result }),
    } as never);

  it('matches a live driver fine still unknown at the version, and sets only the naming', async () => {
    const write = spyWrite(null);
    const at = new Date('2026-12-21T10:00:00.000Z');
    const id = String(new Types.ObjectId());
    await fleetViolationRepository.nameUnknownDriver(id, {
      driverEmployeeId: DRIVER_A1.employeeId,
      version: 3,
      by: ME,
      at,
    });
    const [filter, update] = (write.mock.calls[0] ?? []) as unknown as [
      Record<string, unknown>,
      Record<string, Record<string, unknown>>,
    ];
    expect(filter).toMatchObject({
      isDeleted: false,
      kind: 'driver',
      __v: 3,
      driverEmployeeId: null,
    });
    expect(String(filter['_id'])).toBe(id);
    expect(filter['$or']).toEqual((unknownDriverClause() as { $or: unknown }).$or);
    // Never the money, the car, the dates or `collected`: an old-book or a collected fine keeps all.
    expect(Object.keys(update['$set'] ?? {}).sort()).toEqual([
      'driverEmployeeId',
      'driverNamedAt',
      'driverNamedBy',
      'updatedBy',
    ]);
    expect(update['$inc']).toEqual({ __v: 1 });
  });
});

describe('the service answers as the owner decided (B3)', () => {
  const reachA = [BRANCH_A] as const;
  const read = (doc: FleetViolationDoc | null) =>
    vi.spyOn(fleetViolationRepository, 'findById').mockResolvedValue(doc);

  it('names an unknown fine on his car with his branch’s driver, audits it and signals the branch', async () => {
    const before = fine();
    read(before);
    const named = fine({
      _id: before._id,
      driverEmployeeId: new Types.ObjectId(DRIVER_A1.employeeId),
      driverNamedBy: new Types.ObjectId(ME),
      driverNamedAt: new Date(),
      __v: 1,
    });
    const write = vi.spyOn(fleetViolationRepository, 'nameUnknownDriver').mockResolvedValue(named);
    const out = await fleetViolationService.nameDriver(
      String(before._id),
      { driverEmployeeId: DRIVER_A1.employeeId, version: 0 },
      reachA,
      ME,
    );
    expect(out).toBe(named);
    expect(write.mock.calls[0]?.[1]).toMatchObject({
      driverEmployeeId: DRIVER_A1.employeeId,
      version: 0,
      by: ME,
    });
    expect(auditService.record).toHaveBeenCalledTimes(1);
    expect(signals.calls).toEqual([[BRANCH_A, String(before._id)]]);
  });

  it('names a departed driver of the branch too, and an old-book or collected fine', async () => {
    read(fine({ fromOldBook: true, collected: true }));
    vi.spyOn(fleetViolationRepository, 'nameUnknownDriver').mockResolvedValue(fine({ __v: 1 }));
    await expect(
      fleetViolationService.nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_A2.employeeId, version: 0 },
        reachA,
        ME,
      ),
    ).resolves.toBeDefined();
  });

  it('places a carried fine by its HOME car', async () => {
    read(fine({ vehicleId: new Types.ObjectId(CAR_B), homeVehicleId: new Types.ObjectId(CAR_A) }));
    vi.spyOn(fleetViolationRepository, 'nameUnknownDriver').mockResolvedValue(fine({ __v: 1 }));
    await expect(
      fleetViolationService.nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_A1.employeeId, version: 0 },
        reachA,
        ME,
      ),
    ).resolves.toBeDefined();
  });

  it.each([
    ['a missing or deleted fine', null],
    ['a company (statement) row', fine({ kind: 'vehicle', year: 2026, date: null })],
    ['a fine on another branch’s car', fine({ vehicleId: new Types.ObjectId(CAR_B) })],
    ['a fine on no car', fine({ vehicleId: null, vehicleCode: 'X-1' })],
  ])('404 for %s', async (_label, doc) => {
    read(doc);
    const write = vi.spyOn(fleetViolationRepository, 'nameUnknownDriver');
    await expect(
      fleetViolationService.nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_A1.employeeId, version: 0 },
        reachA,
        ME,
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });
    await expect(
      fleetViolationService.driverChoices(String(new Types.ObjectId()), reachA),
    ).rejects.toMatchObject({ httpStatus: 404 });
    expect(write).not.toHaveBeenCalled();
  });

  it('409 when the fine is already named — before the write, and when the write finds it changed', async () => {
    read(fine({ driverEmployeeId: new Types.ObjectId(DRIVER_A1.employeeId), driverName: null }));
    await expect(
      fleetViolationService.nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_A1.employeeId, version: 0 },
        reachA,
        ME,
      ),
    ).rejects.toMatchObject({ httpStatus: 409, code: ErrorCodes.STALE_DOCUMENT });
    read(fine({ __v: 7 }));
    vi.spyOn(fleetViolationRepository, 'nameUnknownDriver').mockResolvedValue(null);
    await expect(
      fleetViolationService.nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_A1.employeeId, version: 7 },
        reachA,
        ME,
      ),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(auditService.record).not.toHaveBeenCalled();
    expect(signals.calls).toEqual([]);
  });

  it('409 when the version sent is not the one read: the write lands only on the checked car', async () => {
    // A guessed newer version could match the same fine after an edit moved it to B's car, in the
    // gap between the read and the write. The version read is the one whose car was checked.
    for (const version of [3, 5]) {
      read(fine({ __v: 4 }));
      const write = vi.spyOn(fleetViolationRepository, 'nameUnknownDriver');
      await expect(
        fleetViolationService.nameDriver(
          String(new Types.ObjectId()),
          { driverEmployeeId: DRIVER_A1.employeeId, version },
          reachA,
          ME,
        ),
      ).rejects.toMatchObject({ httpStatus: 409, code: ErrorCodes.STALE_DOCUMENT });
      expect(write, `version ${version}`).not.toHaveBeenCalled();
    }
    // Outside the reach it is still the 404 a missing id answers, whatever the version.
    read(fine({ vehicleId: new Types.ObjectId(CAR_B), __v: 4 }));
    await expect(
      fleetViolationService.nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_B1.employeeId, version: 5 },
        reachA,
        ME,
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('400 DRIVER_OUTSIDE_BRANCH for a driver of another branch, and writes nothing', async () => {
    read(fine());
    const write = vi.spyOn(fleetViolationRepository, 'nameUnknownDriver');
    const failure = await fleetViolationService
      .nameDriver(
        String(new Types.ObjectId()),
        { driverEmployeeId: DRIVER_B1.employeeId, version: 0 },
        reachA,
        ME,
      )
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({
      httpStatus: 400,
      code: ErrorCodes.VALIDATION_FAILED,
      details: [{ field: 'body.driverEmployeeId', code: FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH }],
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('lists the car’s branch’s drivers for the dialog, even on an organization-wide reach', async () => {
    read(fine({ vehicleId: new Types.ObjectId(CAR_B) }));
    const choices = await fleetViolationService.driverChoices(String(new Types.ObjectId()), 'all');
    expect(choices.map((c) => c.employeeId)).toEqual([DRIVER_B1.employeeId]);
  });
});

describe('a full edit that changes the driver clears the naming (B2)', () => {
  const named = (): FleetViolationDoc =>
    fine({
      driverEmployeeId: new Types.ObjectId(DRIVER_A1.employeeId),
      driverName: null,
      driverNamedBy: new Types.ObjectId(ME),
      driverNamedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
  const edit = async (input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const before = named();
    vi.spyOn(fleetViolationRepository, 'getById').mockResolvedValue(before);
    const update = vi.spyOn(fleetViolationRepository, 'updateById').mockResolvedValue(before);
    await fleetViolationService.update(
      String(before._id),
      { version: 0, ...input } as never,
      SOMEONE,
    );
    // The last call: a second edit in one test spies on the same spy, first call included.
    return (update.mock.lastCall?.[1] ?? {}) as Record<string, unknown>;
  };

  it('to another driver', async () => {
    expect(await edit({ driverEmployeeId: DRIVER_A2.employeeId })).toMatchObject({
      driverNamedBy: null,
      driverNamedAt: null,
    });
  });

  it('back to «مجهول»', async () => {
    expect(await edit({ driverEmployeeId: null })).toMatchObject({
      driverNamedBy: null,
      driverNamedAt: null,
    });
  });

  it('but keeps it when the driver is left alone, or sent unchanged', async () => {
    expect(await edit({ amount: 30 })).not.toHaveProperty('driverNamedBy');
    expect(await edit({ driverEmployeeId: DRIVER_A1.employeeId })).not.toHaveProperty(
      'driverNamedBy',
    );
  });
});

describe('«حددته أنت» on the row (B5)', () => {
  it('is the reader’s own naming, with the driver’s name; anyone else’s is not', () => {
    const row = fine({
      driverEmployeeId: new Types.ObjectId(DRIVER_A1.employeeId),
      driverNamedBy: new Types.ObjectId(ME),
      driverNamedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    const names = new Map([
      [DRIVER_A1.employeeId, { fullNameAr: 'سامي الوردي', code: DRIVER_A1.code }],
    ]);
    expect(toViolationDto(row, 'A-1', { userId: ME, names })).toMatchObject({
      driverNamedBy: ME,
      driverNamedAt: '2026-12-20T00:00:00.000Z',
      namedByMe: true,
      namedDriver: { fullNameAr: 'سامي الوردي', code: DRIVER_A1.code },
    });
    expect(toViolationDto(row, 'A-1', { userId: SOMEONE, names })).toMatchObject({
      namedByMe: false,
      namedDriver: null,
    });
  });

  it('reads `null` on a row stored before the fields existed (no backfill)', () => {
    expect(toViolationDto(fine())).toMatchObject({
      driverNamedBy: null,
      driverNamedAt: null,
      namedByMe: false,
      namedDriver: null,
      canNameDriver: false,
    });
  });
});

describe('«حدد السائق» is offered only where the naming route accepts it (B1, B5)', () => {
  const UNKNOWN_A = fine();
  const UNKNOWN_B = fine({ vehicleId: new Types.ObjectId(CAR_B) });
  const CARRIED_FROM_A = fine({
    vehicleId: new Types.ObjectId(CAR_B),
    homeVehicleId: new Types.ObjectId(CAR_A),
  });
  const NAMED_A = fine({
    driverEmployeeId: new Types.ObjectId(DRIVER_A1.employeeId),
    driverName: null,
  });
  const BOOK_NAME_A = fine({ driverName: 'اسم من الدفتر' });
  const NO_CAR = fine({ vehicleId: null, vehicleCode: 'X-1' });
  const STATEMENT_A = fine({ kind: 'vehicle', year: 2026, date: null, driverName: null });
  const CAR_NO_BRANCH = fine({ vehicleId: new Types.ObjectId() });
  const PAGE = [
    UNKNOWN_A,
    UNKNOWN_B,
    CARRIED_FROM_A,
    NAMED_A,
    BOOK_NAME_A,
    NO_CAR,
    STATEMENT_A,
    CAR_NO_BRANCH,
  ];
  const idsOf = (...rows: FleetViolationDoc[]) => new Set(rows.map((row) => String(row._id)));

  it('a «مجهول» driver fine whose car (home first) sits in the nameDriver reach — nothing else', () => {
    const branches = new Map<string, string | null>([
      [CAR_A, BRANCH_A],
      [CAR_B, BRANCH_B],
    ]);
    expect(nameableFineIds(PAGE, branches, [BRANCH_A])).toEqual(idsOf(UNKNOWN_A, CARRIED_FROM_A));
    expect(nameableFineIds(PAGE, branches, [BRANCH_B])).toEqual(idsOf(UNKNOWN_B));
    // Organization-wide: every branch, but still never a car with no branch (the route's 404).
    expect(nameableFineIds(PAGE, branches, 'all')).toEqual(
      idsOf(UNKNOWN_A, UNKNOWN_B, CARRIED_FROM_A),
    );
    expect(nameableFineIds(PAGE, branches, [])).toEqual(new Set());
  });

  it('the service reads the cars’ branches once, and not at all for a reader who names nobody', async () => {
    const { carBranches } = await import('../fleet-reach');
    vi.mocked(carBranches).mockClear();
    expect(await fleetViolationService.nameableOf(PAGE, [])).toEqual(new Set());
    expect(carBranches).not.toHaveBeenCalled();
    expect(await fleetViolationService.nameableOf(PAGE, [BRANCH_A])).toEqual(
      idsOf(UNKNOWN_A, CARRIED_FROM_A),
    );
    expect(carBranches).toHaveBeenCalledTimes(1);
  });

  it('the row carries it for this reader; with no viewer it is `false`', () => {
    const nameable = idsOf(UNKNOWN_A);
    expect(toViolationDto(UNKNOWN_A, 'A-1', { userId: ME, nameable }).canNameDriver).toBe(true);
    expect(toViolationDto(UNKNOWN_B, 'B-1', { userId: ME, nameable }).canNameDriver).toBe(false);
    expect(toViolationDto(UNKNOWN_A).canNameDriver).toBe(false);
  });
});

describe('the routes and the controller say who is narrow (R2, R4)', () => {
  const routes = readFileSync(join(HERE, 'violation.routes.ts'), 'utf8');
  const controller = readFileSync(join(HERE, 'violation.controller.ts'), 'utf8');

  it('the list opens on the ledger’s view OR the naming key', () => {
    const list = routes.slice(
      routes.indexOf("'/',"),
      routes.indexOf('asyncHandler(listViolations)'),
    );
    expect(list).toContain('authorizeAny(...FLEET_VIOLATION_READ_KEYS)');
    expect(list).not.toContain('fleetOrgWideOnly');
  });

  it('FULL is an organization-wide view, and nothing else', () => {
    expect(controller).toContain(
      "const full = ctx.permissions['fleetViolation.view'] === 'organization';",
    );
    expect(controller).toContain('full ? undefined : ctx.userId');
  });

  it('the naming routes ask the naming key, and no org-wide guard', () => {
    for (const path of ["'/:id/driver-choices'", "'/:id/driver'"]) {
      const at = routes.indexOf(path);
      const block = routes.slice(at, routes.indexOf('asyncHandler', at));
      expect(block, path).toContain("authorize('fleetViolation.nameDriver')");
      expect(block, path).not.toContain('fleetOrgWideOnly');
    }
  });
});
