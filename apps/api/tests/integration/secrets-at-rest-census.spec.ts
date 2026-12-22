// The operator's count of the TOTP secrets at rest, and its `--write` repair (DB-4, step 1 of 2),
// against MongoDB exactly as `secrets-at-rest.cli.ts` reaches it: connected, the secret store
// registered, the user model loaded after index building is off — and no platform boot.
//
// Every state an account's TOTP can be in is written raw, as the releases and the accidents leave
// it: a plaintext only, both copies, a ref only, a ref of another secret, a ref on a key gone from
// the ring, a ref copied from another account, TOTP on with neither copy, a deleted account, a ref
// that is not even an object. The count must name each, open nothing it should not, write nothing,
// and hand back counts and ObjectIds only; the repair must seal what the boot seals, re-seal what
// diverged from the plaintext, leave what it cannot fix, never put a plaintext in a filter, and
// lose to a re-enrolment that lands in between.
//
// Every secret is drawn here (`authenticator.generateSecret()`); the key ring is the test runtime's
// own, with one synthetic key added for a while to leave a ref on a key the ring no longer has.
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { authenticator } from 'otplib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SecretRef } from '@ecms/contracts';
import { connectMongo, disconnectMongo } from '../../src/infrastructure/database/mongo';
import { env } from '../../src/infrastructure/config/env';
import { cryptoService } from '../../src/platform/crypto';
import { platformCryptoStore, resetSecretStore, setSecretStore } from '../../src/platform/secrets';
// Types only: the modules themselves load after index building is off, as in the CLI.
import type * as CensusModule from '../../src/platform/users/totp-secret-census';
import type * as TotpModule from '../../src/platform/users/totp-secret';
import type * as UserModelModule from '../../src/platform/users/user.model';

let replSet: MongoMemoryReplSet | null = null;
let census: typeof CensusModule;
let totp: typeof TotpModule;
let users: typeof UserModelModule;

/** Every secret this file draws, so a test can look for each where none may be. */
const drawn: string[] = [];
const draw = (): string => {
  const secret = authenticator.generateSecret();
  drawn.push(secret);
  return secret;
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-secrets-at-rest-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

beforeAll(async () => {
  // What the CLI does, in its order.
  setSecretStore(platformCryptoStore);
  await connectMongo(await resolveMongoUri());
  mongoose.set('autoIndex', false);
  census = await import('../../src/platform/users/totp-secret-census');
  totp = await import('../../src/platform/users/totp-secret');
  users = await import('../../src/platform/users/user.model');
}, 180_000);

afterAll(async () => {
  resetSecretStore();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await users.UserModel.collection.deleteMany({});
});

const ACTIVE = (): string => env.PLATFORM_ENCRYPTION_ACTIVE_KEY;
const UPDATED_AT = new Date('2026-01-01T00:00:00.000Z');

const seal = (secret: string, userId: string): Promise<SecretRef> =>
  platformCryptoStore.seal(secret, totp.totpSecretContext(userId));

/** A ref sealed under a synthetic key that the ring holds only while it is sealed. */
const sealOnAKeyLaterDropped = async (secret: string, userId: string): Promise<SecretRef> => {
  const settings = env as unknown as {
    PLATFORM_ENCRYPTION_KEYS: string;
    PLATFORM_ENCRYPTION_ACTIVE_KEY: string;
  };
  const keys = settings.PLATFORM_ENCRYPTION_KEYS;
  const active = settings.PLATFORM_ENCRYPTION_ACTIVE_KEY;
  try {
    settings.PLATFORM_ENCRYPTION_KEYS = `${keys},gone:${Buffer.alloc(32, 21).toString('base64')}`;
    settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = 'gone';
    cryptoService.resetKeyRing();
    return await seal(secret, userId);
  } finally {
    settings.PLATFORM_ENCRYPTION_KEYS = keys;
    settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
    cryptoService.resetKeyRing();
  }
};

/** An account written raw: no schema, no defaults. `secret: undefined` leaves the path out. */
const insert = async (
  id: Types.ObjectId,
  state: { enabled: boolean; secret?: string | null; secretRef?: unknown; isDeleted?: boolean },
): Promise<string> => {
  const subdoc: Record<string, unknown> = {
    enabled: state.enabled,
    backupCodeHashes: [],
    required: false,
  };
  if (state.secret !== undefined) subdoc.secret = state.secret;
  if (state.secretRef !== undefined) subdoc.secretRef = state.secretRef;
  await users.UserModel.collection.insertOne({
    _id: id,
    email: `census-${String(id)}@ecms.local`,
    isDeleted: state.isDeleted ?? false,
    updatedAt: UPDATED_AT,
    security: { totp: subdoc },
  });
  return String(id);
};

const rawTotp = async (id: string) => {
  const doc = await users.UserModel.collection.findOne({ _id: new Types.ObjectId(id) });
  if (doc === null) throw new Error(`no user ${id}`);
  return doc as unknown as {
    updatedAt: Date;
    security: { totp: { secret?: string | null; secretRef?: SecretRef | null } };
  };
};

const opensTo = async (id: string): Promise<string> => {
  const ref = (await rawTotp(id)).security.totp.secretRef;
  if (ref === null || ref === undefined) throw new Error(`no ref on ${id}`);
  return platformCryptoStore.open(ref, totp.totpSecretContext(id));
};

/** Every state at once, in `_id` order, with what each account's plaintext is. */
const buildWorld = async () => {
  const ids = Array.from({ length: 10 }, () => new Types.ObjectId());
  const [A, B, C, D, E, F, G, H, I, J] = ids as [
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
    Types.ObjectId,
  ];
  const secrets = {
    A: draw(),
    B: draw(),
    C: draw(),
    D: draw(),
    E: draw(),
    F: draw(),
    H: draw(),
  };
  const world = {
    // The release before: a plaintext and no `secretRef` key at all.
    plaintextOnly: await insert(A, { enabled: true, secret: secrets.A }),
    // This release: both copies, matching.
    both: await insert(B, {
      enabled: true,
      secret: secrets.B,
      secretRef: await seal(secrets.B, String(B)),
    }),
    // Step 2: the ref alone, the plaintext path removed.
    sealedOnly: await insert(C, { enabled: true, secretRef: await seal(secrets.C, String(C)) }),
    // The deploy overlap: a seal of an older secret beside the re-enrolled plaintext.
    mismatch: await insert(D, {
      enabled: true,
      secret: secrets.D,
      secretRef: await seal(draw(), String(D)),
    }),
    // A key dropped from the ring too early.
    droppedKey: await insert(E, {
      enabled: true,
      secret: secrets.E,
      secretRef: await sealOnAKeyLaterDropped(secrets.E, String(E)),
    }),
    // A ref copied from another account: it names another context.
    moved: await insert(F, { enabled: true, secretRef: await seal(secrets.F, String(J)) }),
    // TOTP on and neither copy.
    noSecret: await insert(G, { enabled: true, secret: null, secretRef: null }),
    // A deleted account, plaintext only — counted and sealed like the rest.
    deleted: await insert(H, { enabled: true, secret: secrets.H, isDeleted: true }),
    // TOTP off, nothing held: not read at all.
    off: await insert(I, { enabled: false, secret: null, secretRef: null }),
    offEmpty: await insert(J, { enabled: false, secret: '' }),
  };
  return { world, secrets };
};

/** The database commands a run sends, for reading their filters and updates. */
const recordCommands = async <T>(run: () => Promise<T>) => {
  const client = mongoose.connection.getClient();
  const seen: { name: string; command: Record<string, unknown> }[] = [];
  const listener = (event: { commandName: string; command: Record<string, unknown> }) => {
    seen.push({ name: event.commandName, command: event.command });
  };
  client.on('commandStarted', listener);
  try {
    return { result: await run(), seen };
  } finally {
    client.off('commandStarted', listener);
  }
};

describe('the count (the dry run)', () => {
  it('names every state, deleted accounts included, with the ids that need a person', async () => {
    const { world } = await buildWorld();
    const { counts, ids } = await census.censusTotpSecrets();
    expect(counts).toEqual({
      scanned: 8,
      enabled: 8,
      plaintextOnly: 2,
      sealedOnly: 2,
      both: 3,
      bothMismatch: 1,
      unopenable: 2,
      enabledWithoutSecret: 1,
      byKeyId: { [ACTIVE()]: 4, gone: 1 },
    });
    expect(ids).toEqual({
      unopenable: [world.droppedKey, world.moved],
      mismatch: [world.mismatch],
      enabledWithoutSecret: [world.noSecret],
    });
  });

  it('writes nothing, and hands back no secret, no ref and no code', async () => {
    await buildWorld();
    const before = await users.UserModel.collection.find({}).sort({ _id: 1 }).toArray();
    const { result, seen } = await recordCommands(() => census.censusTotpSecrets());
    expect(await users.UserModel.collection.find({}).sort({ _id: 1 }).toArray()).toEqual(before);
    // Reads only.
    expect(seen.map((entry) => entry.name).filter((name) => name !== 'getMore')).toEqual(['find']);
    const out = JSON.stringify(result);
    for (const secret of drawn) expect(out).not.toContain(secret);
    expect(out).not.toContain('wrappedKey');
    expect(out).not.toContain('ciphertext');
  });

  it('counts a ref that is not even an object as unopenable', async () => {
    const id = await insert(new Types.ObjectId(), {
      enabled: true,
      secret: draw(),
      secretRef: 'not-a-ref',
    });
    const { counts, ids } = await census.censusTotpSecrets();
    expect(counts).toMatchObject({ scanned: 1, both: 1, unopenable: 1, bothMismatch: 0 });
    expect(counts.byKeyId).toEqual({});
    expect(ids.unopenable).toEqual([id]);
  });
});

describe('--write: the boot’s sealing, then the repair from the plaintext', () => {
  it('seals the plaintext-only accounts, re-seals what diverged, and leaves what it cannot fix', async () => {
    const { world, secrets } = await buildWorld();

    const sealed = await totp.sealLegacyTotpSecrets();
    expect(sealed).toEqual({ scanned: 2, sealed: 2, raced: 0, failed: 0 });
    const resealed = await census.resealDivergentTotpSecrets();
    // A, H (just sealed), B, D and E hold both copies; D and E diverged.
    expect(resealed).toEqual({ checked: 5, divergent: 2, resealed: 2, raced: 0, failed: 0 });

    expect(await opensTo(world.mismatch)).toBe(secrets.D);
    expect(await opensTo(world.droppedKey)).toBe(secrets.E);
    expect(await opensTo(world.plaintextOnly)).toBe(secrets.A);
    expect(await opensTo(world.deleted)).toBe(secrets.H);
    // The plaintext stays — this release still writes and reads it — and no timestamp moves.
    expect((await rawTotp(world.mismatch)).security.totp.secret).toBe(secrets.D);
    for (const id of Object.values(world)) {
      expect((await rawTotp(id)).updatedAt).toEqual(UPDATED_AT);
    }

    const { counts, ids } = await census.censusTotpSecrets();
    expect(counts).toEqual({
      scanned: 8,
      enabled: 8,
      plaintextOnly: 0,
      sealedOnly: 2,
      both: 5,
      bothMismatch: 0,
      // The moved ref has no plaintext beside it: nothing to seal it again from.
      unopenable: 1,
      enabledWithoutSecret: 1,
      byKeyId: { [ACTIVE()]: 7 },
    });
    expect(ids).toEqual({
      unopenable: [world.moved],
      mismatch: [],
      enabledWithoutSecret: [world.noSecret],
    });
  });

  it('finds nothing to do the second time', async () => {
    await buildWorld();
    await totp.sealLegacyTotpSecrets();
    await census.resealDivergentTotpSecrets();
    expect(await totp.sealLegacyTotpSecrets()).toMatchObject({ sealed: 0, failed: 0 });
    expect(await census.resealDivergentTotpSecrets()).toEqual({
      checked: 5,
      divergent: 0,
      resealed: 0,
      raced: 0,
      failed: 0,
    });
  });

  it('never puts a plaintext in a filter, nor in an update', async () => {
    const { secrets } = await buildWorld();
    const { seen } = await recordCommands(async () => {
      await totp.sealLegacyTotpSecrets();
      await census.resealDivergentTotpSecrets();
    });
    const writes = seen.filter((entry) => entry.name === 'update');
    expect(writes.length).toBe(4);
    const filters = seen.flatMap((entry) =>
      entry.name === 'find'
        ? [entry.command.filter]
        : entry.name === 'update'
          ? (entry.command.updates as { q: unknown; u: unknown }[]).flatMap((u) => [u.q, u.u])
          : [],
    );
    const sent = JSON.stringify(filters);
    for (const secret of Object.values(secrets)) expect(sent).not.toContain(secret);
  });

  it('loses to a re-enrolment that lands while it seals, and leaves the new enrolment whole', async () => {
    const { world } = await buildWorld();
    const id = world.mismatch;
    const replacement = draw();
    const original = platformCryptoStore.seal.bind(platformCryptoStore);
    const spy = vi
      .spyOn(platformCryptoStore, 'seal')
      .mockImplementationOnce(async (plain, context) => {
        // The account re-enrols in between, as `setTotp` writes it: the whole subdocument, both
        // copies of the new secret.
        await users.UserModel.collection.updateOne(
          { _id: new Types.ObjectId(id) },
          {
            $set: {
              'security.totp': {
                enabled: true,
                secret: replacement,
                secretRef: await original(replacement, totp.totpSecretContext(id)),
                backupCodeHashes: [],
              },
            },
          },
        );
        return original(plain, context);
      });
    try {
      // Before the boot's sealing, B, D and E hold both copies; D and E diverge, and D comes first.
      const report = await census.resealDivergentTotpSecrets();
      expect(report).toMatchObject({ divergent: 2, raced: 1, resealed: 1, failed: 0 });
    } finally {
      spy.mockRestore();
    }
    expect((await rawTotp(id)).security.totp.secret).toBe(replacement);
    expect(await opensTo(id)).toBe(replacement);
  });

  it('counts a ref that is not even an object as failed, and leaves it', async () => {
    const id = await insert(new Types.ObjectId(), {
      enabled: true,
      secret: draw(),
      secretRef: 'not-a-ref',
    });
    expect(await census.resealDivergentTotpSecrets()).toEqual({
      checked: 1,
      divergent: 0,
      resealed: 0,
      raced: 0,
      failed: 1,
    });
    expect((await rawTotp(id)).security.totp.secretRef).toBe('not-a-ref');
  });
});
