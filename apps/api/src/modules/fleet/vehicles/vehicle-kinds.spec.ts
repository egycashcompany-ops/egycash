// Fleet's export for the crew boards (docs/12-planning/atm-crew-board.md §5.1) — against a REAL
// database (an in-memory Mongo, the `violation-period.spec.ts` form): which «التشغيل» items Fleet
// counts as cash or ATM, the one walker of its active cars, and the facts of named cars.
//
// The promises:
//   · the kind is Fleet's own name test (`operationKind`, dashboard-kinds.ts), over every live
//     `operation` item, ARCHIVED ones included — never a deleted item, never another kind's;
//   · that test is a SUBSTRING test, and its over-inclusion is pinned as it is: «نقل موظفين» and
//     «نقل ATM» are cash («نقل» is tested before «ATM», G-10), English "Treatment" is ATM;
//   · the walk is every ACTIVE, non-deleted car in Fleet's code order (150 and up, then words, then
//     below 150), narrowed in the query by operation and by branch; an empty list answers nothing;
//   · the facts are every named car in one read, inactive and deleted ones included (`active:
//     false`); an id Fleet does not know is absent.
// Every name, code, plate and id here is invented.
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FleetCatalogItemModel } from '../catalogs/catalog-item.model';
import { FleetVehicleModel } from './vehicle.model';
import { fleetVehicleRepository } from './vehicle.repository';
import {
  fleetKindActiveVehicles,
  fleetOperationIdsOfKind,
  fleetVehicleFactsByIds,
  type FleetKindVehicle,
} from './vehicle-kinds';

const ID = (n: number): string => `64d0000000000000000000${String(n).padStart(2, '0')}`;
const oid = (n: number) => new Types.ObjectId(ID(n));

// «التشغيل» items.
const CASH_HAMZA = 1; // «نقل أموال»
const CASH_PLAIN = 2; // «نقل اموال»
const CASH_EN = 3; // "Cash transit"
const ATM = 4; // «ATM»
const PRIVATE = 5; // «ملاكى» — neither
const STAFF = 6; // «نقل موظفين» — cash, by the substring rule
const ATM_TRANSPORT = 7; // «نقل ATM» — cash, «نقل» first (G-10)
const TREATMENT = 8; // "Treatment" — ATM, by the substring rule
const CASH_ARCHIVED = 9; // archived, still counted
const CASH_DELETED = 10; // deleted, never counted
const OTHER_KIND = 11; // a mission type named like a cash operation, never counted

const item = (n: number, ar: string, en: string, over: Record<string, unknown> = {}) => ({
  _id: oid(n),
  kind: 'operation',
  name: { ar, en },
  countsForAlarm: false,
  violationSide: null,
  isActive: true,
  sortOrder: null,
  isDeleted: false,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)),
  ...over,
});

const ITEMS = [
  item(CASH_HAMZA, 'نقل أموال', 'Money transport'),
  item(CASH_PLAIN, 'نقل اموال', 'Money transfer'),
  item(CASH_EN, 'تحصيل', 'Cash transit'),
  item(ATM, 'ATM', 'ATM'),
  item(PRIVATE, 'ملاكى', 'Private'),
  item(STAFF, 'نقل موظفين', 'Staff transport'),
  item(ATM_TRANSPORT, 'نقل ATM', 'ATM transport'),
  item(TREATMENT, 'معالجة', 'Treatment'),
  item(CASH_ARCHIVED, 'نقل أموال قديم', 'Old money transport', { isActive: false }),
  item(CASH_DELETED, 'نقل أموال محذوف', 'Deleted money transport', { isDeleted: true }),
  item(OTHER_KIND, 'نقل أموال', 'Money transport', { kind: 'missionType' }),
];

// Branches and a make.
const BRANCH_A = 40;
const BRANCH_B = 41;
const MAKE = 42;

// Cars.
const CAR_150 = 20; // A, cash, active
const CAR_61 = 21; // B, ATM, active
const CAR_151 = 22; // A, no «التشغيل», active
const CAR_OUT = 23; // A, cash, out of service
const CAR_GONE = 24; // B, cash, deleted
const CAR_WORDS = 25; // no branch (a row older than the rule), ATM, active
const CAR_UNKNOWN = 26; // never written

const car = (
  n: number,
  code: string,
  branch: number | null,
  operation: number | null,
  over: Record<string, unknown> = {},
) => ({
  _id: oid(n),
  code,
  typeId: oid(MAKE),
  plateNumber: `ق ص ${n}`,
  chassisNumber: `CH-T${n}`,
  motorNumber: `MO-T${n}`,
  joinedAt: new Date('2025-01-01T00:00:00.000Z'),
  licenseExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
  licenseClass: null,
  licenseClassId: null,
  operationId: operation === null ? null : oid(operation),
  insuranceCompanyId: null,
  branchId: branch === null ? null : oid(branch),
  departmentId: null,
  radio: { issi: null, motorolaSn: null },
  status: 'active',
  statusReason: null,
  licenseImage: null,
  isDeleted: false,
  createdAt: new Date(Date.UTC(2026, 0, 2, 0, 0, n)),
  ...over,
});

const CARS = [
  car(CAR_61, '61', BRANCH_B, ATM),
  car(CAR_150, '150', BRANCH_A, CASH_HAMZA),
  car(CAR_WORDS, 'MG 2', null, TREATMENT),
  car(CAR_151, '151', BRANCH_A, null),
  car(CAR_OUT, '152', BRANCH_A, CASH_PLAIN, { status: 'outOfService' }),
  car(CAR_GONE, '153', BRANCH_B, CASH_HAMZA, { isDeleted: true }),
];

let server: MongoMemoryServer;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri('ecms-vehicle-kinds'));
  await FleetCatalogItemModel.collection.insertMany(ITEMS);
  await FleetVehicleModel.collection.insertMany(CARS);
});

afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});

afterEach(() => vi.restoreAllMocks());

const sorted = (ids: readonly string[]): string[] => [...ids].sort();
const codes = (cars: readonly FleetKindVehicle[]): string[] => cars.map((c) => c.code);

describe('fleetOperationIdsOfKind — Fleet’s own name test over its «التشغيل» items', () => {
  it('counts «نقل أموال», «نقل اموال» and "Cash transit" as cash', async () => {
    const cash = await fleetOperationIdsOfKind('cash');
    expect(cash).toEqual(expect.arrayContaining([ID(CASH_HAMZA), ID(CASH_PLAIN), ID(CASH_EN)]));
  });

  it('counts «ATM» as ATM, and «ملاكى» as neither', async () => {
    const [cash, atm] = await Promise.all([
      fleetOperationIdsOfKind('cash'),
      fleetOperationIdsOfKind('atm'),
    ]);
    expect(atm).toContain(ID(ATM));
    expect(cash).not.toContain(ID(ATM));
    expect(cash).not.toContain(ID(PRIVATE));
    expect(atm).not.toContain(ID(PRIVATE));
  });

  it('pins the substring rule’s over-inclusion: «نقل موظفين» and «نقل ATM» are cash, "Treatment" is ATM', async () => {
    const [cash, atm] = await Promise.all([
      fleetOperationIdsOfKind('cash'),
      fleetOperationIdsOfKind('atm'),
    ]);
    expect(cash).toEqual(expect.arrayContaining([ID(STAFF), ID(ATM_TRANSPORT)]));
    expect(atm).not.toContain(ID(ATM_TRANSPORT));
    expect(atm).toContain(ID(TREATMENT));
  });

  it('includes an archived item, and never a deleted one or another kind’s', async () => {
    const cash = await fleetOperationIdsOfKind('cash');
    expect(cash).toContain(ID(CASH_ARCHIVED));
    expect(cash).not.toContain(ID(CASH_DELETED));
    expect(cash).not.toContain(ID(OTHER_KIND));
  });

  it('answers exactly those items, each once', async () => {
    expect(sorted(await fleetOperationIdsOfKind('cash'))).toEqual(
      sorted([
        ID(CASH_HAMZA),
        ID(CASH_PLAIN),
        ID(CASH_EN),
        ID(STAFF),
        ID(ATM_TRANSPORT),
        ID(CASH_ARCHIVED),
      ]),
    );
    expect(sorted(await fleetOperationIdsOfKind('atm'))).toEqual(sorted([ID(ATM), ID(TREATMENT)]));
  });
});

describe('fleetKindActiveVehicles — the one walker of the active cars', () => {
  it('walks every active, non-deleted car in Fleet’s code order', async () => {
    const cars = await fleetKindActiveVehicles();
    expect(codes(cars)).toEqual(['150', '151', 'MG 2', '61']);
  });

  it('answers each car’s facts, a car with no branch or no «التشغيل» as null', async () => {
    const cars = await fleetKindActiveVehicles();
    expect(cars.find((c) => c.vehicleId === ID(CAR_150))).toEqual({
      vehicleId: ID(CAR_150),
      code: '150',
      plateNumber: `ق ص ${CAR_150}`,
      typeId: ID(MAKE),
      branchId: ID(BRANCH_A),
      operationId: ID(CASH_HAMZA),
      active: true,
    });
    expect(cars.find((c) => c.vehicleId === ID(CAR_151))?.operationId).toBeNull();
    expect(cars.find((c) => c.vehicleId === ID(CAR_WORDS))?.branchId).toBeNull();
  });

  it('leaves out an inactive car and a deleted one', async () => {
    const ids = (await fleetKindActiveVehicles()).map((c) => c.vehicleId);
    expect(ids).not.toContain(ID(CAR_OUT));
    expect(ids).not.toContain(ID(CAR_GONE));
  });

  it('narrows by operation', async () => {
    const cash = await fleetOperationIdsOfKind('cash');
    const atm = await fleetOperationIdsOfKind('atm');
    expect(codes(await fleetKindActiveVehicles({ operationIds: cash }))).toEqual(['150']);
    expect(codes(await fleetKindActiveVehicles({ operationIds: atm }))).toEqual(['MG 2', '61']);
  });

  it('narrows by branch, and by branch and operation together', async () => {
    expect(codes(await fleetKindActiveVehicles({ branchIds: [ID(BRANCH_A)] }))).toEqual([
      '150',
      '151',
    ]);
    const atm = await fleetOperationIdsOfKind('atm');
    expect(
      codes(await fleetKindActiveVehicles({ operationIds: atm, branchIds: [ID(BRANCH_B)] })),
    ).toEqual(['61']);
  });

  it('answers nothing for an empty operation list, without reading the registry', async () => {
    const list = vi.spyOn(fleetVehicleRepository, 'listVehicles');
    expect(await fleetKindActiveVehicles({ operationIds: [] })).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });

  it('answers nothing for an empty branch list', async () => {
    expect(await fleetKindActiveVehicles({ branchIds: [] })).toEqual([]);
  });
});

describe('fleetVehicleFactsByIds — the facts of named cars, in one read', () => {
  it('answers every named car, inactive and deleted ones as not active; an unknown id is absent', async () => {
    const read = vi.spyOn(fleetVehicleRepository, 'findByIdsSystem');
    const facts = await fleetVehicleFactsByIds([
      ID(CAR_150),
      ID(CAR_OUT),
      ID(CAR_GONE),
      ID(CAR_UNKNOWN),
    ]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(sorted([...facts.keys()])).toEqual(sorted([ID(CAR_150), ID(CAR_OUT), ID(CAR_GONE)]));
    expect(facts.get(ID(CAR_150))?.active).toBe(true);
    expect(facts.get(ID(CAR_OUT))).toEqual({
      vehicleId: ID(CAR_OUT),
      code: '152',
      plateNumber: `ق ص ${CAR_OUT}`,
      typeId: ID(MAKE),
      branchId: ID(BRANCH_A),
      operationId: ID(CASH_PLAIN),
      active: false,
    });
    expect(facts.get(ID(CAR_GONE))?.active).toBe(false);
  });

  it('answers an empty map for no ids', async () => {
    expect((await fleetVehicleFactsByIds([])).size).toBe(0);
  });
});
