// The world of «تصحيح أرقام الكروت» (6d) against a real mongo: a SYNTHETIC repair
// (`fuel-number-repair-synthetic.ts` — invented cars, reserved test card numbers, invented names),
// its 12 Wataniya records exactly as the go-live left them («before»), and their neighbours the
// repair must never touch — a Chill Out card on cars 921 and 901, a Chill Out card on car 941 whose
// number ends like 912's, and two Wataniya travel cards whose names differ from two of the records'
// only by an «S».
//
// A spec using this world replaces the definition module's `REPAIR_DEFINITION` with the synthetic
// one (`vi.mock`, see `fleet-fuel-number-repair.spec.ts`): the real definition holds no number and
// no name to seed from.
//
// PINs are FAKE and distinctive (`P-0001x` …, never four digits), so a leak anywhere is
// unambiguous. They are sealed as every write of this release leaves them (DB-6), but for one card
// still holding its PIN in the clear — one the boot has not sealed — and one that keeps two earlier
// PINs beside its own; both are in cycle C4, so the repair moves them. Photos are go-live-like image
// sub-documents (`<number>.jpg`, its go-live byte size) with a fake file id — no bytes are uploaded.
// Each test starts from this world (`resetRepairWorld`).
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { type Express } from 'express';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { bootPlatform } from '../../../src/platform/kernel/bootstrap';
import { buildApp } from '../../../src/app';
import { moduleManifests } from '../../../src/modules';
import { rbacService } from '../../../src/platform/rbac';
import { authService } from '../../../src/platform/auth';
import { userService } from '../../../src/platform/users';
import { getCache } from '../../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { FleetVehicleModel } from '../../../src/modules/fleet/vehicles/vehicle.model';
import {
  FleetFuelCardModel,
  FleetFuelCardMovementModel,
  type FleetFuelCardDoc,
} from '../../../src/modules/fleet/fuel-cards/fuel-card.model';
import { sealPin } from '../../../src/modules/fleet/fuel-cards/fuel-card-pin';
import { FleetFuelReconciliationModel } from '../../../src/modules/fleet/fuel-cards/reconcile/fuel-reconcile.model';
import {
  CARD_FACTS,
  N,
  SYNTHETIC_CARS,
  SYNTHETIC_REPAIR,
  goLiveOf,
  sNameOf,
} from './fuel-number-repair-synthetic';

export const CARDS = '/api/v1/fleet/fuel-cards';
export const REPAIR = `${CARDS}/number-repair`;
let replSet: MongoMemoryReplSet | null = null;
let actor = '';

export const world = {
  app: undefined as unknown as Express,
  tokens: {
    /** No `fleetFuelCard.view`. */
    stranger: '',
    viewer: '',
    editor: '',
    approver: '',
    /** view + edit + approve — may execute. */
    executor: '',
    revealer: '',
    /** view + the platform's file grants — the Files endpoints, without the reveal grant. */
    filesViewer: '',
    /** Everything the reconciliation and the photos need, too. */
    boss: '',
  },
  /** Car code → registry id. */
  vehicles: new Map<string, Types.ObjectId>(),
};

export const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
export const failure = (res: request.Response) =>
  (
    res.body as {
      error: { code: string; details?: { field: string; code: string; message: string }[] };
    }
  ).error;
export const auth = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];

/** The fake PIN stored with each go-live number that has one — distinctive, never four digits. */
export const pinOf = (number: string): string => `P-${number.slice(-6)}x`;
/** The card whose PIN is still in the clear (`password`), as a release before DB-6 stored it. */
export const LEGACY_PIN_NUMBER = N.a2;
/** The card that keeps two PINs it had before, sealed beside its own, oldest first. */
export const KEPT_PIN_NUMBER = N.a3;
export const KEPT_PINS = ['j', 'k'].map((end) => `P-${KEPT_PIN_NUMBER.slice(-6)}${end}`);

/** A card document and the PINs to write it with: sealed, or in the clear for the one legacy card. */
type CardSeed = Partial<FleetFuelCardDoc> & { number: string; pin: string | null };
const sealedSeed = async ({ pin, ...card }: CardSeed): Promise<Partial<FleetFuelCardDoc>> => {
  const _id = new Types.ObjectId();
  const legacy = card.number === LEGACY_PIN_NUMBER;
  return {
    ...card,
    _id,
    password: legacy ? pin : null,
    passwordRef: legacy || pin === null ? null : await sealPin(String(_id), pin),
    passwordKeptRefs:
      card.number === KEPT_PIN_NUMBER
        ? await Promise.all(KEPT_PINS.map((pin) => sealPin(String(_id), pin)))
        : [],
  };
};

/** A fake Files id per number — stable across the file, so a moved photo is recognisable. */
export const photoIdOf = new Map(
  Object.keys(CARD_FACTS).map((number) => [number, new Types.ObjectId()] as const),
);

/** The card document a number's go-live card is — on `car`, under `name`. */
const goLiveCard = (number: string, car: string, name: string, balance: number): CardSeed => {
  const facts = CARD_FACTS[number] as (typeof CARD_FACTS)[string];
  return {
    vehicleId: world.vehicles.get(car) ?? null,
    label: null,
    company: 'wataniya' as const,
    name,
    number,
    expiresAt: new Date(`${facts.expiresAt}T00:00:00.000Z`),
    pin: facts.hasPin ? pinOf(number) : null,
    balance,
    requestedAmount: null,
    requestedAt: null,
    lastChargedAt: null,
    image: {
      fileId: photoIdOf.get(number) as Types.ObjectId,
      fileName: `${number}.jpg`,
      mime: 'image/jpeg',
      size: facts.photoBytes,
      uploadedAt: new Date('2026-10-04T08:00:00.000Z'),
    },
  };
};

/** The neighbours — never touched by the repair. */
export const NEIGHBOURS = {
  chill921: N.c1,
  chill901: N.c2,
  /** Ends in the same four digits as car 912's record. */
  chill941: N.c5,
  travelS913: N.c6,
  travelS922: N.c7,
};

/** Every fake PIN of the world — none may appear in any answer, line, audit or log. */
export const ALL_PINS: string[] = [
  ...Object.values(CARD_FACTS).flatMap((facts) => (facts.hasPin ? [pinOf(facts.number)] : [])),
  ...KEPT_PINS,
  ...Object.values(NEIGHBOURS).flatMap((number) => [
    `P-${number.slice(-6)}c`,
    `P-${number.slice(-6)}t`,
  ]),
];

/** The extra car — a Chill Out card's, and where a pair card is moved to. */
export const EXTRA_CAR = '941';

let seq = 0;
const mkVehicle = async (code: string) => {
  seq += 1;
  const doc = await FleetVehicleModel.create({
    code,
    typeId: new Types.ObjectId(),
    plateNumber: `R6D-${String(seq)}-${code}`,
    chassisNumber: `6${String(seq).padStart(5, '0')}`,
    motorNumber: `M6D-${String(seq)}-${code}`,
    joinedAt: new Date('2024-01-01'),
    licenseExpiresAt: new Date('2027-01-01'),
    branchId: new Types.ObjectId(),
  });
  world.vehicles.set(code, doc._id);
};

/** The records in «before», their neighbours, and a few charges. */
export const seedRepairWorld = async (): Promise<void> => {
  const seeds: CardSeed[] = [
    ...SYNTHETIC_REPAIR.records.map((r) =>
      goLiveCard(goLiveOf(r.car).number, r.car, goLiveOf(r.car).name, r.goLiveBalance),
    ),
    ...SYNTHETIC_REPAIR.pair.map((p) =>
      goLiveCard(goLiveOf(p.car).number, p.car, goLiveOf(p.car).name, p.openingBefore),
    ),
    ...[
      { number: NEIGHBOURS.chill921, car: '921', name: 'EGYCASHTCS-921' },
      { number: NEIGHBOURS.chill901, car: '901', name: 'EGYCASHTCS-0901-000901' },
      { number: NEIGHBOURS.chill941, car: EXTRA_CAR, name: 'EGYCASHTCS-941' },
    ].map(({ number, car, name }) => ({
      vehicleId: world.vehicles.get(car) as Types.ObjectId,
      label: null,
      company: 'chillout' as const,
      name,
      number,
      expiresAt: new Date('2027-06-30T00:00:00.000Z'),
      pin: `P-${number.slice(-6)}c`,
      balance: 50,
    })),
    ...[
      { number: NEIGHBOURS.travelS913, label: 'سفر 2', name: sNameOf('913') },
      { number: NEIGHBOURS.travelS922, label: 'سفر 5', name: sNameOf('922') },
    ].map(({ number, label, name }) => ({
      vehicleId: null,
      label,
      company: 'wataniya' as const,
      name,
      number,
      expiresAt: new Date('2027-06-30T00:00:00.000Z'),
      pin: `P-${number.slice(-6)}t`,
      balance: 70,
    })),
  ];
  await FleetFuelCardModel.create(await Promise.all(seeds.map(sealedSeed)));
  // A few charges since go-live — information only on the dry run.
  const cardOn = async (car: string) =>
    (await FleetFuelCardModel.findOne({
      vehicleId: world.vehicles.get(car) as Types.ObjectId,
      company: 'wataniya',
    })
      .lean<FleetFuelCardDoc>()
      .exec()) as FleetFuelCardDoc;
  for (const [car, amount, day] of [
    ['901', 500, '2026-10-10'],
    ['901', 750, '2026-10-20'],
    ['932', 1000, '2026-10-15'],
  ] as const) {
    const card = await cardOn(car);
    await FleetFuelCardMovementModel.create({
      cardId: card._id,
      kind: 'charge',
      amount,
      balanceAfter: card.balance,
      counterpartCardId: null,
      receiptId: null,
      at: new Date(`${day}T08:00:00.000Z`),
    });
  }
};

export const cardOnCar = async (car: string, company: FleetFuelCardDoc['company'] = 'wataniya') =>
  (await FleetFuelCardModel.findOne({
    vehicleId: world.vehicles.get(car) as Types.ObjectId,
    company,
    isDeleted: false,
  })
    .lean<FleetFuelCardDoc>()
    .exec()) as FleetFuelCardDoc;
export const cardByNumber = async (number: string) =>
  (await FleetFuelCardModel.findOne({ number, isDeleted: false })
    .lean<FleetFuelCardDoc>()
    .exec()) as FleetFuelCardDoc;

const tokenWith = async (email: string, keys: string[], name = { ar: 'م', last: 'م' }) => {
  const role = await rbacService.createRole(
    { name: { en: email, ar: email }, permissionKeys: keys },
    actor,
  );
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: name.ar, en: 'T' },
      lastName: { ar: name.last, en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.forceActivate(String(user._id));
  await rbacService.ensureAssignment(String(user._id), String(role._id), 'organization');
  return authService.signAccessToken(String(user._id), new Types.ObjectId().toString(), 0);
};

const resolveMongoUri = async (tag: string): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-6d-${tag}-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

/** Boots the platform once for the file; each test starts from the seeded world. */
export const useNumberRepairWorld = (tag: string): void => {
  beforeAll(async () => {
    await bootPlatform({ mongoUri: await resolveMongoUri(tag), modules: moduleManifests });
    world.app = buildApp();
    const { user } = await userService.create(
      {
        email: 'r6d-actor@ecms.local',
        firstName: { ar: 'م', en: 'T' },
        lastName: { ar: 'م', en: 'T' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
    );
    actor = String(user._id);
    for (const code of [...SYNTHETIC_CARS, EXTRA_CAR]) await mkVehicle(code);
    const t = world.tokens;
    t.stranger = await tokenWith('r6d-stranger@ecms.local', ['fleetFuelCharge.view']);
    t.viewer = await tokenWith('r6d-viewer@ecms.local', ['fleetFuelCard.view']);
    t.editor = await tokenWith('r6d-editor@ecms.local', [
      'fleetFuelCard.view',
      'fleetFuelCard.edit',
    ]);
    t.approver = await tokenWith('r6d-approver@ecms.local', [
      'fleetFuelCard.view',
      'fleetFuelCharge.approve',
    ]);
    t.executor = await tokenWith(
      'r6d-executor@ecms.local',
      ['fleetFuelCard.view', 'fleetFuelCard.edit', 'fleetFuelCharge.approve'],
      { ar: 'ممدوح', last: 'تجريبي' },
    );
    t.revealer = await tokenWith('r6d-revealer@ecms.local', [
      'fleetFuelCard.view',
      'fleetFuelCard.reveal',
    ]);
    t.filesViewer = await tokenWith('r6d-files-viewer@ecms.local', [
      'fleetFuelCard.view',
      'file.view',
      'file.download',
    ]);
    t.boss = await tokenWith(
      'r6d-boss@ecms.local',
      [
        'fleetFuelCard.view',
        'fleetFuelCard.edit',
        'fleetFuelCard.reveal',
        'fleetFuelCharge.view',
        'fleetFuelCharge.approve',
        'file.view',
        'file.download',
      ],
      { ar: 'منى', last: 'حسن' },
    );
  }, 240_000);

  beforeEach(async () => {
    await Promise.all([
      FleetFuelCardModel.deleteMany({}).exec(),
      FleetFuelCardMovementModel.deleteMany({}).exec(),
      FleetFuelReconciliationModel.deleteMany({}).exec(),
      AuditLogModel.deleteMany({ 'entityRef.entityType': 'fuelCard' }).exec(),
    ]);
    await seedRepairWorld();
  });

  afterAll(async () => {
    await getCache().close();
    await disconnectMongo();
    if (replSet !== null) await replSet.stop();
    replSet = null;
  });
};
