// The fuel-card PIN sealed at rest (DB-6), end to end through Express and MongoDB: a create and an
// edit store it sealed and nothing else; the reveal opens it for a holder of its grant only; a ref
// that will not open is a server error and never «no PIN»; the boot seals and clears every PIN an
// earlier release left in the clear, moving neither `__v` nor `updatedAt`, and loses to an edit that
// lands in between; a rollback and a return lose no PIN — the typed one is the card's, the one
// before it is kept sealed, and the operator can swap them; the nightly re-wrap moves both onto a
// new key; the count names every state; and no PIN reaches an answer, an audit row or a log.
//
// The PINs are FAKE and distinctive (`P-000001x` …, never four digits), so one anywhere it must not
// be is unambiguous. The key ring is the test runtime's own, with synthetic keys added for a while.
// The earlier release is played by raw writes: the PIN in `password`, `__v` moved by one, and
// nothing said of the two refs it does not know.
import { inspect } from 'node:util';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { Types } from 'mongoose';
import { type Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  type AuditChange,
  type FleetFuelCardDto,
  type FleetFuelCardSecretDto,
  type SecretRef,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetModule } from '../../src/modules/fleet/fleet.module';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { cryptoService } from '../../src/platform/crypto';
import { platformCryptoStore } from '../../src/platform/secrets';
import { env } from '../../src/infrastructure/config/env';
import { logger } from '../../src/infrastructure/logging/logger';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import {
  FleetFuelCardModel,
  type FleetFuelCardDoc,
} from '../../src/modules/fleet/fuel-cards/fuel-card.model';
import {
  pinContext,
  rotateFuelCardPinKeys,
  sealLegacyFuelCardPins,
} from '../../src/modules/fleet/fuel-cards/fuel-card-pin';
import {
  censusFuelCardPins,
  restoreKeptFuelCardPin,
} from '../../src/modules/fleet/fuel-cards/fuel-card-pin-census';

const CARDS = '/api/v1/fleet/fuel-cards';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let actor = '';
const tokens = { viewer: '', editor: '', revealer: '' };

/** Every PIN this file writes, so a test can look for each where none may be. */
const drawn: string[] = [];
const draw = (): string => {
  const pin = `P-${String(drawn.length + 1).padStart(6, '0')}x`;
  drawn.push(pin);
  return pin;
};
const leaks = (text: string): string[] => drawn.filter((pin) => text.includes(pin));
/** Everything any test logged, whole: an Error's message and nested fields too. */
const logs: string[] = [];

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fuel-pin-sealed-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const makeUser = async (email: string): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.forceActivate(String(user._id));
  return String(user._id);
};
const tokenWith = async (name: string, permissionKeys: string[]): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: name, ar: name }, permissionKeys },
    actor,
  );
  const id = await makeUser(`${name}@ecms.local`);
  await rbacService.ensureAssignment(id, String(role._id), 'organization');
  return authService.signAccessToken(id, new Types.ObjectId().toString(), 0);
};
const auth = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];
const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorCode = (res: request.Response): string =>
  (res.body as { error: { code: string } }).error.code;

/** The stored document as MongoDB holds it — no schema, no defaults. */
type RawCard = {
  _id: Types.ObjectId;
  __v: number;
  updatedAt: Date;
  isDeleted: boolean;
  password?: string | null;
  passwordRef?: SecretRef | null;
  passwordKeptRefs?: SecretRef[];
};
const raw = async (id: string): Promise<RawCard> => {
  const doc = await FleetFuelCardModel.collection.findOne({ _id: new Types.ObjectId(id) });
  if (doc === null) throw new Error(`no card ${id}`);
  return doc as unknown as RawCard;
};
const seal = (id: string, pin: string): Promise<SecretRef> =>
  platformCryptoStore.seal(pin, pinContext(id));
const opened = async (id: string): Promise<string> => {
  const ref = (await raw(id)).passwordRef;
  if (ref == null) throw new Error(`no passwordRef on ${id}`);
  return platformCryptoStore.open(ref, pinContext(id));
};
/** The PINs a card keeps from before, oldest first. */
const keptOn = async (id: string): Promise<string[]> =>
  Promise.all(
    ((await raw(id)).passwordKeptRefs ?? []).map((ref) =>
      platformCryptoStore.open(ref, pinContext(id)),
    ),
  );

let seq = 0;
/** A live card as an earlier release wrote it: none of the PIN fields but `password`. */
const insert = async (
  fields: Partial<Pick<RawCard, 'password' | 'passwordRef' | 'passwordKeptRefs' | 'isDeleted'>>,
  _id = new Types.ObjectId(),
): Promise<string> => {
  seq += 1;
  const at = new Date('2026-10-04T08:00:00.000Z');
  await FleetFuelCardModel.collection.insertOne({
    _id,
    vehicleId: null,
    label: `سفر ${String(seq)}`,
    company: 'wataniya',
    name: `EGYCASH-SEALED-${String(seq)}`,
    number: `TEST-SEALED-${String(seq)}`,
    expiresAt: new Date('2027-05-31T00:00:00.000Z'),
    balance: 0,
    requestedAmount: null,
    requestedAt: null,
    lastChargedAt: null,
    image: null,
    schemaVersion: 1,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdBy: null,
    updatedBy: null,
    createdAt: at,
    updatedAt: at,
    __v: 7,
    ...fields,
  } as unknown as FleetFuelCardDoc);
  return String(_id);
};
/** An edit on the release before this one: it sees no PIN, demands one, and stores what is typed. */
const editOnTheEarlierRelease = (id: string, pin: string) =>
  FleetFuelCardModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: { password: pin, updatedAt: new Date() }, $inc: { __v: 1 } },
  );

const create = async (pin: string): Promise<FleetFuelCardDto> => {
  seq += 1;
  const res = await request(app)
    .post(CARDS)
    .set(...auth(tokens.editor))
    .send({
      vehicleId: null,
      label: `سفر ${String(seq)}`,
      company: 'wataniya',
      name: `EGYCASH-SEALED-${String(seq)}`,
      number: `TEST-SEALED-${String(seq)}`,
      expiresAt: '2027-05-31',
      password: pin,
    });
  expect(res.status, res.text).toBe(201);
  expect(leaks(res.text)).toEqual([]);
  return data<FleetFuelCardDto>(res);
};
const patch = async (id: string, body: Record<string, unknown>): Promise<FleetFuelCardDto> => {
  const res = await request(app)
    .patch(`${CARDS}/${id}`)
    .set(...auth(tokens.editor))
    .send({ ...body, version: (await raw(id)).__v });
  expect(res.status, res.text).toBe(200);
  expect(leaks(res.text)).toEqual([]);
  return data<FleetFuelCardDto>(res);
};
const reveal = (id: string, token = tokens.revealer) =>
  request(app)
    .get(`${CARDS}/${id}/password`)
    .set(...auth(token));
const revealed = async (id: string): Promise<string | null> => {
  const res = await reveal(id);
  expect(res.status, res.text).toBe(200);
  return data<FleetFuelCardSecretDto>(res).password;
};
/** The changes of a card's newest audit row, waiting for it to be the `count`-th. */
const changesOf = async (id: string, count: number): Promise<AuditChange[]> => {
  const rows = await vi.waitFor(async () => {
    const found = await AuditLogModel.find({
      'entityRef.entityType': 'fuelCard',
      'entityRef.entityId': id,
    })
      .sort({ _id: 1 })
      .lean<{ changes: AuditChange[] }[]>()
      .exec();
    expect(found).toHaveLength(count);
    return found;
  });
  return rows.at(-1)?.changes ?? [];
};

const settings = env as unknown as {
  PLATFORM_ENCRYPTION_KEYS: string;
  PLATFORM_ENCRYPTION_ACTIVE_KEY: string;
};
/** Run with one synthetic key added to the ring, and active. */
const withKey = async <T>(keyId: string, byte: number, run: () => Promise<T>): Promise<T> => {
  const { PLATFORM_ENCRYPTION_KEYS: keys, PLATFORM_ENCRYPTION_ACTIVE_KEY: active } = settings;
  try {
    settings.PLATFORM_ENCRYPTION_KEYS = `${keys},${keyId}:${Buffer.alloc(32, byte).toString('base64')}`;
    settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = keyId;
    cryptoService.resetKeyRing();
    return await run();
  } finally {
    settings.PLATFORM_ENCRYPTION_KEYS = keys;
    settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
    cryptoService.resetKeyRing();
  }
};
/** A ref on a key the ring no longer has: it opens for nobody. */
const sealOnAKeyLaterDropped = (id: string, pin: string): Promise<SecretRef> =>
  withKey('gone', 21, () => seal(id, pin));

const NONE = { scanned: 0, sealed: 0, cleared: 0, emptied: 0, kept: 0, raced: 0, failed: 0 };

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  actor = await makeUser('sealed-actor@ecms.local');
  tokens.viewer = await tokenWith('sealed-viewer', ['fleetFuelCard.view']);
  tokens.editor = await tokenWith('sealed-editor', [
    'fleetFuelCard.view',
    'fleetFuelCard.create',
    'fleetFuelCard.edit',
  ]);
  tokens.revealer = await tokenWith('sealed-revealer', [
    'fleetFuelCard.view',
    'fleetFuelCard.reveal',
  ]);
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) {
    vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
      logs.push(inspect(args, { depth: 12, maxStringLength: null, maxArrayLength: null }));
    });
  }
}, 240_000);

beforeEach(async () => {
  await FleetFuelCardModel.collection.deleteMany({});
  logs.length = 0;
});

afterAll(async () => {
  vi.restoreAllMocks();
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

/** What each test ends with: no PIN and no ref in a log or an audit row. */
const expectNothingSaid = async (): Promise<void> => {
  const trail = JSON.stringify(await AuditLogModel.find({}).lean().exec());
  for (const text of [trail, logs.join('\n')]) {
    expect(leaks(text)).toEqual([]);
    expect(text).not.toMatch(/passwordRef|passwordKeptRefs|ciphertext|wrappedKey/u);
  }
};

describe('a card created and read over HTTP', () => {
  it('stores the PIN sealed and nothing in the clear, and shows it to its own grant only', async () => {
    const pin = draw();
    const card = await create(pin);
    expect(card.hasPassword).toBe(true);

    const stored = await raw(card.id);
    expect([stored.password, stored.passwordKeptRefs]).toEqual([null, []]);
    expect(stored.passwordRef).toMatchObject({
      provider: 'platformCrypto',
      keyId: env.PLATFORM_ENCRYPTION_ACTIVE_KEY,
    });
    expect(leaks(JSON.stringify(stored))).toEqual([]);

    // The list, the card and its log say there is a PIN and carry neither it nor its ref.
    for (const path of ['', `/${card.id}`, `/movements?cardId=${card.id}`]) {
      const res = await request(app)
        .get(`${CARDS}${path}`)
        .set(...auth(tokens.revealer));
      expect(res.status, path).toBe(200);
      expect(leaks(res.text), path).toEqual([]);
      expect(res.text, path).not.toMatch(/passwordRef|passwordKeptRefs|ciphertext|platformCrypto/u);
    }

    const shown = await reveal(card.id);
    expect(shown.status).toBe(200);
    expect(shown.headers['cache-control']).toContain('no-store');
    expect(shown.body.data).toEqual({ password: pin });
    // The cards' view grant alone, or with the edit grant, reveals nothing.
    for (const token of [tokens.viewer, tokens.editor]) {
      const refused = await reveal(card.id, token);
      expect(refused.status).toBe(403);
      expect(leaks(refused.text)).toEqual([]);
    }
    expect(await changesOf(card.id, 1)).toContainEqual({
      field: 'hasPassword',
      old: null,
      new: true,
    });
    await expectNothingSaid();
  });

  it('reveals null for a card with no PIN — whatever the empty form, and for a kept one alone', async () => {
    const id = new Types.ObjectId();
    const keptRef = await seal(String(id), draw());
    for (const card of [
      await insert({}),
      await insert({ password: null, passwordRef: null }),
      await insert({ password: '' }),
      await insert({ password: null, passwordRef: null, passwordKeptRefs: [keptRef] }, id),
    ]) {
      expect(await revealed(card)).toBeNull();
      const res = await request(app)
        .get(`${CARDS}/${card}`)
        .set(...auth(tokens.viewer));
      expect(data<FleetFuelCardDto>(res).hasPassword).toBe(false);
    }
  });

  it('answers 500 — never null — for a ref copied from another card', async () => {
    const [mine, other] = [await create(draw()), await create(draw())];
    await FleetFuelCardModel.collection.updateOne(
      { _id: new Types.ObjectId(mine.id) },
      { $set: { passwordRef: (await raw(other.id)).passwordRef } },
    );
    const res = await reveal(mine.id);
    expect([res.status, errorCode(res)]).toEqual([500, ErrorCodes.INTERNAL]);
    expect((res.body as { data?: unknown }).data).toBeUndefined();
    // The card still says it has one.
    const card = await request(app)
      .get(`${CARDS}/${mine.id}`)
      .set(...auth(tokens.viewer));
    expect(data<FleetFuelCardDto>(card).hasPassword).toBe(true);
    // The log names the card, the key and the error — nothing of the PIN or the ref.
    expect(logs.join('\n')).toContain(mine.id);
    expect(logs.join('\n')).toContain('DecryptionError');
    await expectNothingSaid();
  });
});

describe('an edit', () => {
  it('replaces the PIN: the old one is only kept sealed, the change is audited without either', async () => {
    const [before, after] = [draw(), draw()];
    const card = await create(before);
    const was = (await raw(card.id)).passwordRef;
    await patch(card.id, { password: after });
    expect(await revealed(card.id)).toBe(after);
    const stored = await raw(card.id);
    expect(stored.password).toBeNull();
    expect(stored.passwordRef).not.toEqual(was);
    expect(stored.passwordKeptRefs).toEqual([was]);
    expect(leaks(JSON.stringify(stored))).toEqual([]);
    // `hasPassword` did not move, so this line is all that says the PIN changed.
    expect(await changesOf(card.id, 2)).toEqual([
      { field: 'password', old: '[redacted]', new: '[redacted]' },
    ]);
    await expectNothingSaid();
  });

  it('gives a card its first PIN: audited as one that was not there', async () => {
    const id = await insert({ password: null });
    const pin = draw();
    await patch(id, { password: pin });
    expect(await revealed(id)).toBe(pin);
    expect(await changesOf(id, 1)).toEqual([
      { field: 'hasPassword', old: false, new: true },
      { field: 'password', old: null, new: '[redacted]' },
    ]);
  });

  it('writes nothing of the PIN when the dialog sends the revealed one back, or sends none', async () => {
    const pin = draw();
    const card = await create(pin);
    const was = await raw(card.id);
    await patch(card.id, { password: pin, name: 'EGYCASH-RENAMED' });
    await patch(card.id, { name: 'EGYCASH-RENAMED-AGAIN' });
    const stored = await raw(card.id);
    expect(stored.passwordRef).toEqual(was.passwordRef);
    expect(stored.__v).toBe(was.__v + 2);
    expect((await changesOf(card.id, 3)).map((change) => change.field)).toEqual(['name']);
    const fields = (
      await AuditLogModel.find({ 'entityRef.entityId': card.id }).lean<
        {
          changes: AuditChange[];
        }[]
      >()
    ).flatMap((row) => row.changes.map((change) => change.field));
    expect(fields).not.toContain('password');
  });

  it('seals a PIN still in the clear when the same one is sent back, with no audit line for it', async () => {
    const pin = draw();
    const id = await insert({ password: pin });
    await patch(id, { password: pin, name: 'EGYCASH-RENAMED' });
    const stored = await raw(id);
    expect(stored.password).toBeNull();
    expect(await opened(id)).toBe(pin);
    expect((await changesOf(id, 1)).map((change) => change.field)).toEqual(['name']);
    await expectNothingSaid();
  });

  it('repairs a PIN that will not open: typed again, it is sealed anew', async () => {
    const pin = draw();
    const id = new Types.ObjectId();
    await insert(
      { password: null, passwordRef: await sealOnAKeyLaterDropped(String(id), pin) },
      id,
    );
    expect((await reveal(String(id))).status).toBe(500);
    await patch(String(id), { password: pin });
    expect(await revealed(String(id))).toBe(pin);
    // The dead ref is gone from the card, so the operator's count stops naming it.
    expect((await censusFuelCardPins()).counts).toMatchObject({ kept: 0, unopenable: 0 });
    expect(await changesOf(String(id), 1)).toEqual([
      { field: 'password', old: '[redacted]', new: '[redacted]' },
    ]);
    await expectNothingSaid();
  });

  it('keeps every PIN that another replaced, once, and no edit without one touches them', async () => {
    const [current, kept, typed] = [draw(), draw(), draw()];
    const id = new Types.ObjectId();
    const card = String(id);
    await insert(
      {
        password: null,
        passwordRef: await seal(card, current),
        passwordKeptRefs: [await seal(card, kept)],
      },
      id,
    );
    await patch(card, { name: 'EGYCASH-RENAMED' });
    await patch(card, { password: current });
    expect(await keptOn(card)).toEqual([kept]);
    await patch(card, { password: typed });
    expect([await revealed(card), await keptOn(card)]).toEqual([typed, [kept, current]]);
    // Typed back: it is the card's again, and not one of those kept beside it.
    await patch(card, { password: kept });
    expect([await revealed(card), await keptOn(card)]).toEqual([kept, [current, typed]]);
  });

  it('keeps the PIN when a dialog loaded from the earlier release is saved on this one', async () => {
    const [right, demanded] = [draw(), draw()];
    const card = await create(right);
    // What that release's list said of the card: no PIN — it knows of `password` alone — on the
    // version the card still has here, because sealing does not move it. Its dialog demanded one.
    const { password, __v: version } = await raw(card.id);
    expect(password).toBeNull();
    const res = await request(app)
      .patch(`${CARDS}/${card.id}`)
      .set(...auth(tokens.editor))
      .send({ name: 'EGYCASH-RENAMED', password: demanded, version });
    expect(res.status, res.text).toBe(200);
    expect([await revealed(card.id), await keptOn(card.id)]).toEqual([demanded, [right]]);
    // The operator's count names the card, and brings the right one back.
    expect((await censusFuelCardPins()).ids.kept).toEqual([card.id]);
    expect(await restoreKeptFuelCardPin(card.id)).toBe('swapped');
    expect(await revealed(card.id)).toBe(right);
    await expectNothingSaid();
  });

  it('keeps a PIN still in the clear that another replaces before the boot has sealed it', async () => {
    const [sealedOne, plain, typed] = [draw(), draw(), draw()];
    const id = new Types.ObjectId();
    const card = await insert(
      { password: plain, passwordRef: await seal(String(id), sealedOne) },
      id,
    );
    await patch(card, { password: typed });
    expect([await revealed(card), await keptOn(card)]).toEqual([typed, [sealedOne, plain]]);
    expect((await raw(card)).password).toBeNull();
    await expectNothingSaid();
  });

  it('refuses an empty or null PIN, as before: one can be changed, never removed', async () => {
    const card = await create(draw());
    for (const password of ['', null]) {
      const res = await request(app)
        .patch(`${CARDS}/${card.id}`)
        .set(...auth(tokens.editor))
        .send({ password, version: 0 });
      expect(res.status).toBe(400);
    }
    expect((await raw(card.id)).passwordRef).not.toBeNull();
  });
});

describe('the boot’s sealing of the PINs in the clear', () => {
  it('handles every kind of card, deleted ones too, and moves neither __v nor updatedAt', async () => {
    const pins = Array.from({ length: 6 }, draw);
    const [plain, gone, same, typed, sealed, lost] = pins as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const ids = Array.from({ length: 8 }, () => new Types.ObjectId()) as [
      Types.ObjectId,
      Types.ObjectId,
      Types.ObjectId,
      Types.ObjectId,
      Types.ObjectId,
      Types.ObjectId,
      Types.ObjectId,
      Types.ObjectId,
    ];
    const cards = {
      plain: await insert({ password: plain }, ids[0]),
      deleted: await insert({ password: gone, isDeleted: true }, ids[1]),
      empty: await insert({ password: '' }, ids[2]),
      same: await insert({ password: same, passwordRef: await seal(String(ids[3]), same) }, ids[3]),
      typed: await insert(
        { password: typed, passwordRef: await seal(String(ids[4]), sealed) },
        ids[4],
      ),
      unopenable: await insert(
        { password: typed, passwordRef: await sealOnAKeyLaterDropped(String(ids[5]), lost) },
        ids[5],
      ),
      none: await insert({ password: null, passwordRef: null }, ids[6]),
      done: await insert(
        { password: null, passwordRef: await seal(String(ids[7]), sealed) },
        ids[7],
      ),
    };
    const before = Object.fromEntries(
      await Promise.all(Object.entries(cards).map(async ([k, id]) => [k, await raw(id)] as const)),
    ) as Record<keyof typeof cards, RawCard>;

    const counts = { ...NONE, scanned: 6, sealed: 2, cleared: 1, emptied: 1, kept: 2 };
    expect(await sealLegacyFuelCardPins()).toEqual(counts);

    expect(await FleetFuelCardModel.collection.countDocuments({ password: { $type: 2 } })).toBe(0);
    expect(await opened(cards.plain)).toBe(plain);
    expect(await opened(cards.deleted)).toBe(gone);
    expect(await opened(cards.typed)).toBe(typed);
    expect(await keptOn(cards.typed)).toEqual([sealed]);
    expect(await opened(cards.unopenable)).toBe(typed);
    const after = Object.fromEntries(
      await Promise.all(Object.entries(cards).map(async ([k, id]) => [k, await raw(id)] as const)),
    ) as Record<keyof typeof cards, RawCard>;
    // The refs that stay, and the two that are kept, are what they were — moved as they are.
    expect(after.same.passwordRef).toEqual(before.same.passwordRef);
    expect(after.typed.passwordKeptRefs).toEqual([before.typed.passwordRef]);
    expect(after.unopenable.passwordKeptRefs).toEqual([before.unopenable.passwordRef]);
    expect([after.empty.passwordRef ?? null, after.plain.passwordKeptRefs ?? []]).toEqual([
      null,
      [],
    ]);
    // A card with nothing in the clear is not written.
    expect([after.none, after.done]).toEqual([before.none, before.done]);
    for (const key of Object.keys(cards) as (keyof typeof cards)[]) {
      expect([after[key].__v, after[key].updatedAt], key).toEqual([
        before[key].__v,
        before[key].updatedAt,
      ]);
    }
    expect(leaks(JSON.stringify(after))).toEqual([]);

    // One line of counts, and one naming the cards that now keep an earlier PIN.
    const said = logs.join('\n');
    expect(logs).toHaveLength(2);
    for (const id of [cards.typed, cards.unopenable]) expect(said).toContain(id);
    for (const id of [cards.plain, cards.deleted, cards.same]) expect(said).not.toContain(id);
    await expectNothingSaid();

    logs.length = 0;
    expect(await sealLegacyFuelCardPins()).toEqual(NONE);
    expect(logs).toEqual([]);
  });

  it('never sends a PIN to the database, in a filter or in an update', async () => {
    for (let i = 0; i < 3; i += 1) await insert({ password: draw() });
    const client = FleetFuelCardModel.db.getClient();
    const seen: string[] = [];
    const listener = (event: { command: Record<string, unknown> }) => {
      seen.push(JSON.stringify(event.command));
    };
    client.on('commandStarted', listener);
    try {
      expect(await sealLegacyFuelCardPins(2)).toMatchObject({ scanned: 3, sealed: 3 });
    } finally {
      client.off('commandStarted', listener);
    }
    expect(seen.length).toBeGreaterThanOrEqual(5);
    expect(leaks(seen.join('\n'))).toEqual([]);
  });

  it('loses to a PIN typed on an older replica between the read and the write; the next boot seals it', async () => {
    const [first, typed] = [draw(), draw()];
    const id = await insert({ password: first });
    const real = platformCryptoStore.seal.bind(platformCryptoStore);
    const spy = vi
      .spyOn(platformCryptoStore, 'seal')
      .mockImplementationOnce(async (pin, context) => {
        await editOnTheEarlierRelease(id, typed);
        return real(pin, context);
      });
    try {
      expect(await sealLegacyFuelCardPins()).toEqual({ ...NONE, scanned: 1, raced: 1 });
    } finally {
      spy.mockRestore();
    }
    expect([(await raw(id)).password, await revealed(id)]).toEqual([typed, typed]);
    expect(await sealLegacyFuelCardPins()).toEqual({ ...NONE, scanned: 1, sealed: 1 });
    expect(await revealed(id)).toBe(typed);
  });

  it('two processes at once seal each card once', async () => {
    const cards = new Map<string, string>();
    for (let i = 0; i < 5; i += 1) {
      const pin = draw();
      cards.set(await insert({ password: pin }), pin);
    }
    const [a, b] = await Promise.all([sealLegacyFuelCardPins(), sealLegacyFuelCardPins()]);
    expect([a.sealed + b.sealed, a.failed + b.failed, a.kept + b.kept]).toEqual([5, 0, 0]);
    for (const [id, pin] of cards) expect(await revealed(id)).toBe(pin);
  });

  it('does not turn a dialog open since before it stale', async () => {
    const id = await insert({ password: draw() });
    const version = (await raw(id)).__v;
    await sealLegacyFuelCardPins();
    const res = await request(app)
      .patch(`${CARDS}/${id}`)
      .set(...auth(tokens.editor))
      .send({ name: 'EGYCASH-RENAMED', version });
    expect(res.status, res.text).toBe(200);
  });
});

describe('a rollback and a return', () => {
  it('loses no PIN: the typed one is the card’s, the one from before is kept, and an operator swaps them', async () => {
    const [original, first, second] = [draw(), draw(), draw()];
    const card = await create(original);

    // Rolled back: that release shows no PIN on this card, so any edit asks for one.
    await editOnTheEarlierRelease(card.id, first);
    // Back on this release, before its boot has reached the card and after.
    expect(await revealed(card.id)).toBe(first);
    expect(await sealLegacyFuelCardPins()).toEqual({ ...NONE, scanned: 1, kept: 1 });
    expect(await revealed(card.id)).toBe(first);
    expect(await keptOn(card.id)).toEqual([original]);
    expect(logs.join('\n')).toContain(card.id);

    // `--restore-kept-pin`: the two change places as they are, and again back.
    const start = await raw(card.id);
    expect(await restoreKeptFuelCardPin(card.id)).toBe('swapped');
    expect(await revealed(card.id)).toBe(original);
    const swapped = await raw(card.id);
    expect([[swapped.passwordRef], swapped.passwordKeptRefs]).toEqual([
      start.passwordKeptRefs,
      [start.passwordRef],
    ]);
    // The PIN changed under any dialog open since before, so that dialog is refused.
    expect(swapped.__v).toBe(start.__v + 1);
    expect(await restoreKeptFuelCardPin(card.id)).toBe('swapped');
    expect(await revealed(card.id)).toBe(first);
    const back = await raw(card.id);
    expect([back.passwordRef, back.passwordKeptRefs]).toEqual([
      start.passwordRef,
      start.passwordKeptRefs,
    ]);

    // A second rollback: the PIN from before the FIRST is still kept, and the one after it too.
    await editOnTheEarlierRelease(card.id, second);
    expect(await sealLegacyFuelCardPins()).toEqual({ ...NONE, scanned: 1, kept: 1 });
    expect(await revealed(card.id)).toBe(second);
    expect(await keptOn(card.id)).toEqual([original, first]);
    // Run again and again it brings back each one, the latest first, and comes round to the start.
    const three = await raw(card.id);
    for (const pin of [first, original, second]) {
      expect(await restoreKeptFuelCardPin(card.id)).toBe('swapped');
      expect(await revealed(card.id)).toBe(pin);
      const all = [pin, ...(await keptOn(card.id))].sort();
      expect(all).toEqual([original, first, second].sort());
    }
    const round = await raw(card.id);
    expect([round.passwordRef, round.passwordKeptRefs]).toEqual([
      three.passwordRef,
      three.passwordKeptRefs,
    ]);
    expect(leaks(JSON.stringify(round))).toEqual([]);
    await expectNothingSaid();
  });

  it('keeps the right PIN through a second rollback, restored or typed there and left alone', async () => {
    const [original, first, second] = [draw(), draw(), draw()];
    // The one from before was right, and the operator brought it back.
    const restored = await create(original);
    await editOnTheEarlierRelease(restored.id, first);
    await sealLegacyFuelCardPins();
    expect(await restoreKeptFuelCardPin(restored.id)).toBe('swapped');
    // The one typed was right, so there was nothing to do; an edit even sends it back.
    const settled = await create(original);
    await editOnTheEarlierRelease(settled.id, first);
    await sealLegacyFuelCardPins();
    await patch(settled.id, { password: first });

    for (const [card, right, wrong] of [
      [restored, original, first],
      [settled, first, original],
    ] as const) {
      await editOnTheEarlierRelease(card.id, second);
      expect(await sealLegacyFuelCardPins()).toEqual({ ...NONE, scanned: 1, kept: 1 });
      expect([await revealed(card.id), await keptOn(card.id)]).toEqual([second, [wrong, right]]);
      expect(await restoreKeptFuelCardPin(card.id)).toBe('swapped');
      expect(await revealed(card.id)).toBe(right);
    }
    await expectNothingSaid();
  });

  it('refuses to restore where there is nothing to restore, or it would hide a PIN', async () => {
    const [current, kept, typed] = [draw(), draw(), draw()];
    const id = new Types.ObjectId();
    const card = String(id);
    expect(await restoreKeptFuelCardPin(card)).toBe('notFound');
    await insert({ password: null, passwordRef: await seal(card, current) }, id);
    expect(await restoreKeptFuelCardPin(card)).toBe('noKeptPin');

    const set = (fields: Record<string, unknown>) =>
      FleetFuelCardModel.collection.updateOne({ _id: id }, { $set: fields });
    await set({ passwordKeptRefs: [await seal(card, kept)], password: typed });
    expect(await restoreKeptFuelCardPin(card)).toBe('heldInTheClear');
    const lost = await sealOnAKeyLaterDropped(card, typed);
    await set({ passwordKeptRefs: [lost], password: null });
    const before = await raw(card);
    expect(await restoreKeptFuelCardPin(card)).toBe('keptUnopenable');
    expect(await raw(card)).toEqual(before);

    // Beside one that opens, the one that does not is passed over, and stays.
    await set({ passwordKeptRefs: [await seal(card, kept), lost] });
    expect(await restoreKeptFuelCardPin(card)).toBe('swapped');
    expect(await revealed(card)).toBe(kept);
    expect((await raw(card)).passwordKeptRefs).toEqual([before.passwordRef, lost]);
  });

  // Each alone, because each has its own condition in the write: the string an older replica stores
  // would win over any ref, and a ref written meanwhile would be lost.
  it.each(['password', 'passwordRef', 'passwordKeptRefs', 'one more kept'] as const)(
    'loses to a write between its read and its own: %s',
    async (changed) => {
      const [current, kept, typed] = [draw(), draw(), draw()];
      const id = new Types.ObjectId();
      const card = String(id);
      const keptRefs = [await seal(card, kept)];
      await insert(
        { password: null, passwordRef: await seal(card, current), passwordKeptRefs: keptRefs },
        id,
      );
      const fields = {
        password: { password: typed },
        passwordRef: { passwordRef: await seal(card, typed) },
        passwordKeptRefs: { passwordKeptRefs: [await seal(card, typed)] },
        'one more kept': { passwordKeptRefs: [...keptRefs, await seal(card, typed)] },
      }[changed];
      let between: RawCard | null = null;
      const real = platformCryptoStore.open.bind(platformCryptoStore);
      const spy = vi
        .spyOn(platformCryptoStore, 'open')
        .mockImplementationOnce(async (ref, context) => {
          await FleetFuelCardModel.collection.updateOne({ _id: id }, { $set: fields });
          between = await raw(card);
          return real(ref, context);
        });
      try {
        expect(await restoreKeptFuelCardPin(card)).toBe('raced');
      } finally {
        spy.mockRestore();
      }
      expect(between).not.toBeNull();
      expect(await raw(card)).toEqual(between);
    },
  );
});

describe('the nightly re-wrap (DEC-33)', () => {
  it('is Fleet’s scheduled task at 02:40', () => {
    const task = fleetModule.scheduledTasks?.find((t) => t.key === 'fleet.rotateFuelCardPinKeys');
    expect(task).toMatchObject({ cron: '40 2 * * *', ownerService: 'fleet' });
  });

  it('moves a card’s PIN and all it keeps onto the new key, deleted cards too, past one that fails', async () => {
    const [current, kept, older, gone, stranded] = [draw(), draw(), draw(), draw(), draw()];
    const ids = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()] as const;
    // First in `_id` order, on a key the ring no longer has: it fails every night.
    const failing = await insert(
      { password: null, passwordRef: await sealOnAKeyLaterDropped(String(ids[0]), stranded) },
      ids[0],
    );
    const live = await insert(
      {
        password: null,
        passwordRef: await seal(String(ids[1]), current),
        passwordKeptRefs: [await seal(String(ids[1]), older), await seal(String(ids[1]), kept)],
      },
      ids[1],
    );
    const deleted = await insert(
      { password: null, passwordRef: await seal(String(ids[2]), gone), isDeleted: true },
      ids[2],
    );
    const before = await raw(live);
    await withKey('rot2', 11, async () => {
      expect(await rotateFuelCardPinKeys(1)).toEqual({ rotated: 4, failed: 1 });
      const after = await raw(live);
      expect(
        [after.passwordRef, ...(after.passwordKeptRefs ?? [])].map((ref) => ref?.keyId),
      ).toEqual(['rot2', 'rot2', 'rot2']);
      expect((await raw(deleted)).passwordRef?.keyId).toBe('rot2');
      expect((await raw(failing)).passwordRef?.keyId).toBe('gone');
      expect([after.__v, after.updatedAt]).toEqual([before.__v, before.updatedAt]);
      expect(await revealed(live)).toBe(current);
      expect(await keptOn(live)).toEqual([older, kept]);
      expect(await opened(deleted)).toBe(gone);
      // Through the task itself, a second night finds only the one that cannot move.
      const task = fleetModule.scheduledTasks?.find((t) => t.key === 'fleet.rotateFuelCardPinKeys');
      logs.length = 0;
      await task?.handler({} as never);
      expect(logs.join('\n')).toMatch(/rotated: 0,\s+failed: 1\b/u);
    });
    await expectNothingSaid();
  });
});

describe('the count (`secrets-at-rest.cli.ts`)', () => {
  it('names every state, deleted cards included, writes nothing and hands back no PIN', async () => {
    const ids = Array.from({ length: 9 }, () => new Types.ObjectId());
    const at = (index: number): Types.ObjectId => ids[index] as Types.ObjectId;
    const name = (index: number): string => String(ids[index]);
    await insert({ password: null }, at(0));
    await insert({ password: '' }, at(1));
    await insert({ password: draw() }, at(2));
    await insert({ password: draw(), isDeleted: true }, at(3));
    await insert({ password: null, passwordRef: await seal(name(4), draw()) }, at(4));
    const both = draw();
    await insert({ password: both, passwordRef: await seal(name(5), both) }, at(5));
    await insert({ password: draw(), passwordRef: await seal(name(6), draw()) }, at(6));
    await insert(
      { password: null, passwordRef: await sealOnAKeyLaterDropped(name(7), draw()) },
      at(7),
    );
    // Its own PIN opens, and one it keeps; the other kept one does not.
    await insert(
      {
        password: null,
        passwordRef: await seal(name(8), draw()),
        passwordKeptRefs: [
          await sealOnAKeyLaterDropped(name(8), draw()),
          await seal(name(8), draw()),
        ],
      },
      at(8),
    );
    const before = await FleetFuelCardModel.collection.find({}).sort({ _id: 1 }).toArray();

    const result = await censusFuelCardPins();
    expect(result.counts).toEqual({
      scanned: 9,
      withPin: 7,
      plaintextOnly: 2,
      sealedOnly: 3,
      both: 2,
      bothMismatch: 1,
      kept: 1,
      unopenable: 2,
      byKeyId: { [env.PLATFORM_ENCRYPTION_ACTIVE_KEY]: 5, gone: 2 },
    });
    expect(result.ids).toEqual({ unopenable: [name(7), name(8)], kept: [name(8)] });
    expect(leaks(JSON.stringify(result))).toEqual([]);
    expect(await FleetFuelCardModel.collection.find({}).sort({ _id: 1 }).toArray()).toEqual(before);

    // After the boot's sealing — what `--write` runs — nothing is in the clear.
    await sealLegacyFuelCardPins();
    const after = await censusFuelCardPins();
    expect(after.counts).toMatchObject({
      withPin: 7,
      plaintextOnly: 0,
      sealedOnly: 7,
      both: 0,
      bothMismatch: 0,
      kept: 2,
      unopenable: 2,
    });
    expect(after.ids.kept).toEqual([name(6), name(8)]);
    expect(leaks(JSON.stringify(await FleetFuelCardModel.collection.find({}).toArray()))).toEqual(
      [],
    );
  });
});
