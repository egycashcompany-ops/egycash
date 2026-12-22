// Offline grants (ADR-043, offline-mode design §3.8, §3.9, §3.11), against a REAL database (an
// in-memory Mongo), because what decides them is what only the store can answer: which conditional
// write wins a race, which grants a filter reaches, which indexes exist before the first write.
//
// The promises:
//   · issue: an active, eligible account, the switch on, and one of the caller's OWN passkeys — or,
//     for a PIN grant, no passkey and the receipt of the caller's own PIN step-up; the
//     secret is returned once and only its SHA-256 is kept; at most three active grants, a fourth
//     replacing the one least recently in contact — also when two issues race for the last place;
//     one grant per session, the one whose request began last, and a session counted once, so
//     overlapping issues from one session replace no other phone; a revocation that raced the
//     insert still reaching it;
//   · status(): every row of §3.8's answer table, in its order, by an injected clock;
//   · check: anonymous, moves nothing; an unknown id, a wrong secret and a revoked grant answer
//     the same; `wiped` revokes an active grant as `wiped-on-device` and nothing else;
//   · renew: only with the secret, for the caller's own grant; slides the 72 hours by the server's
//     clock; reports changed permissions once; renewing an expired grant can replace another; a
//     revoked grant is never revived, also when the revocation lands mid-renew;
//   · the hooks: each revokes what its decision reaches, with the reason it is given, and the first
//     revocation's reason stays;
//   · the switch for one account (OM10 as built): on, everyone; off, only the pilot accounts, by
//     username without regard to case, eligibility still on top; an account taken off the list
//     answers wipe at its next contact, as with the switch off.
//
// Stubbed: the user lookup, the settings switch and pilot list, and the audit sink (the I/O around
// the grants).
// Real: the grant, passkey and session collections, the hashing, and `timingSafeEqual` (wrapped
// only so a test can see it was used).
import { createHash } from 'node:crypto';
import type * as NodeCrypto from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  OFFLINE_MAX_HOURS,
  type IssueOfflineGrant,
  type OfflineGrantStatusDto,
} from '@ecms/contracts';
import { runWithContext } from '../../infrastructure/http/request-context';
import { type AuthContext } from '../../shared/types';
import { type UserDoc } from '../users';
import type { SteppedUp, StepUpStep } from './step-up';

interface AuditRow {
  action: string;
  entityRef: { entityId: string };
  changes?: { field: string; old: unknown; new: unknown }[];
  actor?: { userId: string | null; ip: string | null; userAgent: string | null };
}

const world = vi.hoisted(() => ({
  users: new Map<string, unknown>(),
  enabled: true,
  /** `auth.offline.pilotAccounts`, as an administrator typed it. */
  pilots: [] as string[],
  /** Every setting key read, in order. */
  settingReads: [] as string[],
  audit: [] as AuditRow[],
  /** Runs inside each audit write: a test holds an issue there, after its insert, to interleave. */
  onAudit: null as ((row: AuditRow) => Promise<void>) | null,
}));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeCrypto>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});
vi.mock('../settings', () => ({
  settingsService: {
    resolve: async (key: string) => {
      world.settingReads.push(key);
      if (key === 'auth.offline.enabled') return world.enabled;
      if (key === 'auth.offline.pilotAccounts') return world.pilots;
      throw new Error(`unexpected setting ${key}`);
    },
  },
}));
vi.mock('../audit', () => ({
  auditService: {
    record: async (row: AuditRow) => {
      world.audit.push(row);
      await world.onAudit?.(row);
    },
  },
}));
vi.mock('../users', () => ({
  userService: {
    findByIdSystem: async (id: string) => world.users.get(id) ?? null,
  },
}));

const { timingSafeEqual } = await import('node:crypto');
const { OFFLINE_GRANTS_PER_ACCOUNT, OfflineGrantService } = await import('./offline-grant.service');
const { OfflineGrantModel, offlineGrantIndexesReady } = await import('./offline-grant.model');
const { PasskeyModel } = await import('./passkey.model');
const { SessionModel } = await import('./session.model');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX = OFFLINE_MAX_HOURS * HOUR;

let server: MongoMemoryServer;
let nowMs = Date.now();
const at = (): Date => new Date(nowMs);
const advance = (ms: number): void => {
  nowMs += ms;
};
const service = new OfflineGrantService({ now: at });

type Bag = Record<string, unknown>;
const makeUser = (over: Bag = {}, security: Bag = {}): UserDoc => {
  const user = {
    _id: new Types.ObjectId(),
    status: 'active',
    employeeId: new Types.ObjectId(),
    externalSubject: null,
    security: { permissionVersion: 1, ...security },
    ...over,
  } as unknown as UserDoc;
  world.users.set(String(user._id), user);
  return user;
};
/** The account as an administrator or HR leaves it, read live at the next contact. */
const change = (user: UserDoc, over: Bag): void => {
  Object.assign(user, over);
};
const bumpPermissions = (user: UserDoc): void => {
  user.security.permissionVersion += 1;
};

const ctxOf = (user: UserDoc, sessionId = String(new Types.ObjectId())): AuthContext =>
  ({ userId: String(user._id), sessionId }) as unknown as AuthContext;

const ACTOR = { ip: '10.0.0.7', userAgent: 'Mozilla/5.0 (iPhone)' };
const actingAs = <T>(userId: string | null, fn: () => Promise<T>): Promise<T> =>
  runWithContext({ requestId: 'req_test', actor: { userId, ...ACTOR } }, fn);

let credentialSeq = 0;
const addPasskey = async (user: UserDoc): Promise<string> => {
  credentialSeq += 1;
  const credentialId = `cred-${String(credentialSeq)}-${String(user._id)}`;
  await PasskeyModel.create({
    userId: user._id,
    credentialId,
    publicKey: 'cHVibGlj',
    counter: 0,
    transports: ['internal'],
    deviceType: 'multiDevice',
    backedUp: true,
    name: 'iPhone',
    createdAt: at(),
    lastUsedAt: null,
    createdSessionId: null,
  });
  return credentialId;
};

const enrol = async (user: UserDoc, ctx = ctxOf(user), deviceLabel = 'iPhone') => {
  const credentialId = await addPasskey(user);
  const issued = await actingAs(ctx.userId, () =>
    service.issue(ctx, { deviceLabel, unlockMethod: 'passkey', boundCredentialId: credentialId }),
  );
  return { ...issued, ctx, credentialId };
};

const passkeyInput = async (user: UserDoc, deviceLabel = 'iPhone'): Promise<IssueOfflineGrant> => ({
  deviceLabel,
  unlockMethod: 'passkey',
  boundCredentialId: await addPasskey(user),
});

/**
 * What `authService.stepUp` hands the controller once the person proved it is them (`step-up.ts`
 * mints it; the step-up itself is tested there, and over HTTP in `auth-offline.spec.ts`).
 */
const receiptFor = (user: UserDoc, step: StepUpStep = 'offline-pin-step-up'): SteppedUp =>
  ({ userId: String(user._id), step }) as SteppedUp;

/** A PIN grant, issued as the controller issues it: after the step-up, with its receipt. */
const enrolPin = async (user: UserDoc, ctx = ctxOf(user), deviceLabel = 'Android') => {
  const issued = await actingAs(ctx.userId, () =>
    service.issue(ctx, { deviceLabel, unlockMethod: 'pin' }, receiptFor(user)),
  );
  return { ...issued, ctx };
};

/** Holds the next issue right after its insert, at its audit row, until `release` is called. */
const holdAfterInsert = () => {
  let written!: () => void;
  const reached = new Promise<void>((resolve) => {
    written = resolve;
  });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  world.onAudit = async (row) => {
    if (row.action !== 'offlineGrantIssued') return;
    world.onAudit = null;
    written();
    await released;
  };
  return { reached, release };
};

/** Holds the next read of the cap (the grant find filtered on expiry) until `release` is called. */
const holdNextCapRead = () => {
  let readNext!: () => void;
  const reached = new Promise<void>((resolve) => {
    readNext = resolve;
  });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const real = OfflineGrantModel.find.bind(OfflineGrantModel);
  let armed = true;
  vi.spyOn(OfflineGrantModel, 'find').mockImplementation(((filter: Record<string, unknown>) => {
    const query = real(filter);
    if (armed && 'expiresAt' in filter) {
      armed = false;
      const exec = query.exec.bind(query);
      query.exec = (async () => {
        readNext();
        await released;
        return exec();
      }) as typeof query.exec;
    }
    return query;
  }) as unknown as typeof OfflineGrantModel.find);
  return { reached, release };
};

/** The session `ctx` names, as a hook (or a close that keeps grants) left it: closed as `reason`. */
const closedSession = async (ctx: AuthContext, reason: string): Promise<void> => {
  await SessionModel.create({
    _id: new Types.ObjectId(ctx.sessionId),
    userId: new Types.ObjectId(ctx.userId),
    family: `family-${ctx.sessionId}`,
    currentTokenHash: `hash-${ctx.sessionId}`,
    createdAt: at(),
    lastUsedAt: at(),
    expiresAt: new Date(nowMs + DAY),
    revokedAt: at(),
    revokedReason: reason,
  });
};

const grantOf = async (id: string) => {
  const grant = await OfflineGrantModel.findById(id).lean().exec();
  if (grant === null) throw new Error(`no grant ${id}`);
  return grant;
};
const activeIdsOf = async (user: UserDoc): Promise<string[]> =>
  (
    await OfflineGrantModel.find({
      userId: user._id,
      revokedAt: null,
      expiresAt: { $gte: at() },
    })
      .lean()
      .exec()
  )
    .map((grant) => String(grant._id))
    .sort();

const revokedRows = (grantId: string): AuditRow[] =>
  world.audit.filter(
    (row) =>
      row.action === 'offlineGrantRevoked' &&
      row.changes?.some((c) => c.field === 'grantId' && c.new === grantId),
  );
const reasonOf = (row: AuditRow | undefined): unknown =>
  row?.changes?.find((c) => c.field === 'reason')?.new;

const failure = async (promise: Promise<unknown>): Promise<{ code: string; status: number }> => {
  try {
    await promise;
  } catch (error) {
    const { code, httpStatus } = error as { code: string; httpStatus: number };
    return { code, status: httpStatus };
  }
  throw new Error('expected a refusal');
};

/** Another spelling of the same 32 bytes: the last character's two unused bits flipped. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const sameBytesOtherSpelling = (secret: string): string => {
  const last = ALPHABET.indexOf(secret.slice(-1));
  return `${secret.slice(0, -1)}${ALPHABET[last ^ 1] ?? ''}`;
};
const otherSecret = (secret: string): string =>
  `${secret.slice(0, 10)}${secret[10] === 'A' ? 'B' : 'A'}${secret.slice(11)}`;

const keep = (over: Partial<OfflineGrantStatusDto> = {}) => ({
  action: 'keep',
  reason: null,
  serverTime: at().toISOString(),
  expired: false,
  permissionsChanged: false,
  ...over,
});
const wipe = (reason: 'closed' | 'accountStopped') => ({
  action: 'wipe',
  reason,
  serverTime: at().toISOString(),
  expiresAt: null,
  expired: false,
  permissionsChanged: false,
});

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  // As in production: no automatic index build, so only `offlineGrantIndexesReady` builds them.
  await mongoose.connect(server.getUri('ecms-offline-grants'), { autoIndex: false });
});

afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});

beforeEach(async () => {
  await OfflineGrantModel.deleteMany({}).exec();
  await PasskeyModel.deleteMany({}).exec();
  await SessionModel.deleteMany({}).exec();
  world.users.clear();
  world.enabled = true;
  world.pilots = [];
  world.settingReads = [];
  world.audit = [];
  world.onAudit = null;
  nowMs = Date.now();
});

afterEach(() => {
  vi.resetAllMocks().restoreAllMocks();
  vi.mocked(timingSafeEqual).mockClear();
});

// First, on purpose: the index promise is held once per process.
describe('offline_grants indexes', () => {
  it('builds every index before the first grant is written, once, and retries after a failure', async () => {
    const before = await OfflineGrantModel.collection.indexes().catch(() => []);
    expect(before.map((index) => index.name).filter((name) => name !== '_id_')).toEqual([]);

    const build = vi.spyOn(OfflineGrantModel, 'createIndexes');
    build.mockRejectedValueOnce(new Error('primary stepped down'));
    const user = makeUser();
    const credentialId = await addPasskey(user);
    const input: IssueOfflineGrant = {
      deviceLabel: 'iPhone',
      unlockMethod: 'passkey',
      boundCredentialId: credentialId,
    };
    await expect(service.issue(ctxOf(user), input)).rejects.toThrow('primary stepped down');
    expect(await OfflineGrantModel.countDocuments().exec()).toBe(0);

    await service.issue(ctxOf(user), input);
    await service.issue(ctxOf(user), input);
    await offlineGrantIndexesReady();
    expect(build).toHaveBeenCalledTimes(2);

    const indexes = await OfflineGrantModel.collection.indexes();
    const byName = new Map(indexes.map((index) => [index.name, index]));
    expect(byName.get('ix_userId_revokedAt')?.key).toEqual({ userId: 1, revokedAt: 1 });
    expect(byName.get('ix_sessionId')?.key).toEqual({ sessionId: 1 });
    expect(byName.get('ix_boundCredentialId')?.key).toEqual({ boundCredentialId: 1 });
    expect(byName.get('ix_boundCredentialId')?.partialFilterExpression).toEqual({
      boundCredentialId: { $type: 'string' },
    });
    expect(byName.get('ttl_purgeAt')?.key).toEqual({ purgeAt: 1 });
    expect(byName.get('ttl_purgeAt')?.expireAfterSeconds).toBe(0);
  });
});

describe('issue', () => {
  it('turns offline use on and returns the secret once, keeping only its SHA-256', async () => {
    const user = makeUser({}, { permissionVersion: 4 });
    const ctx = ctxOf(user);
    const { grantId, checkSecret, serverTime, expiresAt, credentialId } = await enrol(user, ctx);

    expect(checkSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(checkSecret, 'base64url')).toHaveLength(32);
    expect(serverTime).toBe(at().toISOString());
    expect(expiresAt).toBe(new Date(nowMs + MAX).toISOString());

    const grant = await grantOf(grantId);
    expect(grant.checkSecretHash).toBe(
      createHash('sha256').update(Buffer.from(checkSecret, 'base64url')).digest('hex'),
    );
    expect(JSON.stringify(grant)).not.toContain(checkSecret);
    expect(grant).toMatchObject({
      deviceLabel: 'iPhone',
      unlockMethod: 'passkey',
      boundCredentialId: credentialId,
      permissionVersion: 4,
      userAgent: ACTOR.userAgent,
      ip: ACTOR.ip,
      revokedAt: null,
      revokedReason: null,
    });
    expect(String(grant.userId)).toBe(String(user._id));
    expect(String(grant.employeeId)).toBe(String(user.employeeId));
    expect(String(grant.sessionId)).toBe(ctx.sessionId);
    expect(grant.lastContactAt.getTime()).toBe(nowMs);
    expect(grant.createdAt.getTime()).toBe(nowMs);
    expect(grant.purgeAt.getTime()).toBe(nowMs + MAX + 30 * DAY);

    // Audited once, and the secret is in no audit row and in no answer after this one.
    const issued = world.audit.filter((row) => row.action === 'offlineGrantIssued');
    expect(issued).toHaveLength(1);
    expect(issued[0]?.entityRef.entityId).toBe(String(user._id));
    expect(JSON.stringify(world.audit)).not.toContain(checkSecret);
    expect(JSON.stringify(await service.list(ctx))).not.toContain(checkSecret);
    expect(JSON.stringify(await service.list(ctx))).not.toContain(grant.checkSecretHash);
  });

  it('gives every grant its own secret', async () => {
    const user = makeUser();
    const first = await enrol(user);
    const second = await enrol(user);
    expect(first.checkSecret).not.toBe(second.checkSecret);
  });

  it.each([
    ['no employee behind it', { employeeId: null }],
    [
      'an external identity',
      {
        externalSubject: {
          moduleId: 'gold',
          subjectType: 'customer',
          subjectId: new Types.ObjectId(),
        },
      },
    ],
  ])('refuses an account with %s (403), and writes nothing', async (_label, over) => {
    const user = makeUser(over);
    const credentialId = await addPasskey(user);
    expect(
      await failure(
        service.issue(ctxOf(user), {
          deviceLabel: 'iPhone',
          unlockMethod: 'passkey',
          boundCredentialId: credentialId,
        }),
      ),
    ).toEqual({ code: ErrorCodes.AUTH_OFFLINE_NOT_ELIGIBLE, status: 403 });
    expect(await OfflineGrantModel.countDocuments().exec()).toBe(0);
  });

  it.each([['suspended'], ['archived'], ['invited']])(
    'refuses a %s account as not active (401)',
    async (status) => {
      const user = makeUser({ status });
      const credentialId = await addPasskey(user);
      expect(
        await failure(
          service.issue(ctxOf(user), {
            deviceLabel: 'iPhone',
            unlockMethod: 'passkey',
            boundCredentialId: credentialId,
          }),
        ),
      ).toEqual({ code: ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE, status: 401 });
      expect(await OfflineGrantModel.countDocuments().exec()).toBe(0);
    },
  );

  it('refuses a deleted account as not active', async () => {
    const user = makeUser();
    const credentialId = await addPasskey(user);
    world.users.delete(String(user._id));
    expect(
      (
        await failure(
          service.issue(ctxOf(user), {
            deviceLabel: 'iPhone',
            unlockMethod: 'passkey',
            boundCredentialId: credentialId,
          }),
        )
      ).code,
    ).toBe(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE);
  });

  it('refuses while the switch is off (403), and writes nothing', async () => {
    world.enabled = false;
    const user = makeUser();
    const credentialId = await addPasskey(user);
    expect(
      await failure(
        service.issue(ctxOf(user), {
          deviceLabel: 'iPhone',
          unlockMethod: 'passkey',
          boundCredentialId: credentialId,
        }),
      ),
    ).toEqual({ code: ErrorCodes.AUTH_OFFLINE_DISABLED, status: 403 });
    expect(await OfflineGrantModel.countDocuments().exec()).toBe(0);
  });

  it('binds only one of the caller’s own passkeys, by its WebAuthn credential id (422 otherwise)', async () => {
    const user = makeUser();
    const colleague = makeUser();
    const theirs = await addPasskey(colleague);
    const mine = await addPasskey(user);
    const mineRow = await PasskeyModel.findOne({ credentialId: mine }).lean().exec();
    for (const boundCredentialId of [theirs, 'never-registered', String(mineRow?._id)]) {
      expect(
        await failure(
          service.issue(ctxOf(user), {
            deviceLabel: 'iPhone',
            unlockMethod: 'passkey',
            boundCredentialId,
          }),
        ),
        boundCredentialId,
      ).toEqual({ code: ErrorCodes.AUTH_OFFLINE_CREDENTIAL_UNKNOWN, status: 422 });
    }
    expect(await OfflineGrantModel.countDocuments().exec()).toBe(0);
  });

  // S3b: the PIN unlock, on the receipt of the caller's own step-up (the password, and the TOTP
  // code where the account has one), which the controller runs first.
  it('issues a PIN grant on the step-up’s receipt: bound to no passkey, and needing none', async () => {
    const user = makeUser({}, { permissionVersion: 2 });
    const ctx = ctxOf(user);
    const exists = vi.spyOn(PasskeyModel, 'exists');
    // The account has no passkey at all.
    expect(await PasskeyModel.countDocuments({ userId: user._id }).exec()).toBe(0);
    const { grantId, checkSecret, serverTime, expiresAt } = await enrolPin(user, ctx);

    expect(checkSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(serverTime).toBe(at().toISOString());
    expect(expiresAt).toBe(new Date(nowMs + MAX).toISOString());
    const grant = await grantOf(grantId);
    expect(grant).toMatchObject({
      deviceLabel: 'Android',
      unlockMethod: 'pin',
      boundCredentialId: null,
      permissionVersion: 2,
      revokedAt: null,
    });
    expect(String(grant.sessionId)).toBe(ctx.sessionId);
    expect(grant.checkSecretHash).toBe(
      createHash('sha256').update(Buffer.from(checkSecret, 'base64url')).digest('hex'),
    );
    // No passkey was looked for, at the check or after the insert (`revokedMeanwhile`).
    expect(exists).not.toHaveBeenCalled();

    const issued = world.audit.filter((row) => row.action === 'offlineGrantIssued');
    expect(issued.map((row) => row.changes)).toEqual([
      [
        { field: 'grantId', old: null, new: grantId },
        { field: 'deviceLabel', old: null, new: 'Android' },
        { field: 'unlockMethod', old: null, new: 'pin' },
      ],
    ]);
    expect((await service.list(ctx)).map((row) => [row.id, row.unlockMethod, row.current])).toEqual(
      [[grantId, 'pin', true]],
    );
    // Answered keep at its contact, like any grant.
    expect((await service.check({ grantId, checkSecret })).action).toBe('keep');
  });

  it('refuses a PIN grant without the step-up’s receipt, or with one of another person or step', async () => {
    const user = makeUser();
    const colleague = makeUser();
    const pin = { deviceLabel: 'Android', unlockMethod: 'pin' } as const;
    for (const receipt of [
      undefined,
      null,
      receiptFor(colleague),
      receiptFor(user, 'passkey-step-up'),
    ]) {
      expect(
        await failure(
          receipt === undefined
            ? service.issue(ctxOf(user), pin)
            : service.issue(ctxOf(user), pin, receipt),
        ),
        JSON.stringify(receipt),
      ).toEqual({ code: ErrorCodes.BUSINESS_RULE_VIOLATION, status: 422 });
    }
    expect(await OfflineGrantModel.countDocuments().exec()).toBe(0);
    expect(world.audit).toEqual([]);
  });

  it('checks the account, eligibility and the switch for a PIN grant as for any other', async () => {
    const stopped = makeUser({ status: 'suspended' });
    expect((await failure(enrolPin(stopped))).code).toBe(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE);
    const noEmployee = makeUser({ employeeId: null });
    expect((await failure(enrolPin(noEmployee))).code).toBe(ErrorCodes.AUTH_OFFLINE_NOT_ELIGIBLE);
    world.enabled = false;
    expect((await failure(enrolPin(makeUser()))).code).toBe(ErrorCodes.AUTH_OFFLINE_DISABLED);
    // A pilot account issues one with the switch off (OM10), as it would a fingerprint grant.
    const pilot = makeUser({ username: 'pin.pilot' });
    world.pilots = ['PIN.Pilot'];
    expect((await grantOf((await enrolPin(pilot)).grantId)).unlockMethod).toBe('pin');
    expect(await OfflineGrantModel.countDocuments().exec()).toBe(1);
  });

  it.each(['admin-force-logout', 'password-changed', 'user-revoked'])(
    'revokes a new PIN grant when its session was closed as %s meanwhile, reading no passkey',
    async (reason) => {
      const user = makeUser();
      const ctx = ctxOf(user);
      await closedSession(ctx, reason);
      const exists = vi.spyOn(PasskeyModel, 'exists');
      const { grantId } = await enrolPin(user, ctx);
      const grant = await grantOf(grantId);
      expect(grant.revokedReason).toBe(reason);
      expect(grant.revokedBy).toBeNull();
      expect(revokedRows(grantId)[0]?.actor).toEqual({ userId: null, ...ACTOR });
      expect(exists).not.toHaveBeenCalled();
    },
  );

  it('keeps a new PIN grant when its session closed as logout meanwhile, as that close does', async () => {
    const user = makeUser();
    const ctx = ctxOf(user);
    await closedSession(ctx, 'logout');
    const { grantId } = await enrolPin(user, ctx);
    expect((await grantOf(grantId)).revokedAt).toBeNull();
  });

  it('counts PIN grants toward three, and a fourth of either method replaces the least recently contacted', async () => {
    const user = makeUser();
    const a = await enrolPin(user, ctxOf(user), 'A');
    advance(HOUR);
    const b = await enrol(user, ctxOf(user), 'B');
    advance(HOUR);
    const c = await enrolPin(user, ctxOf(user), 'C');
    advance(HOUR);
    const d = await enrolPin(user, ctxOf(user), 'D');
    expect(await activeIdsOf(user)).toEqual([b.grantId, c.grantId, d.grantId].sort());
    expect((await grantOf(a.grantId)).revokedReason).toBe('replaced');
    advance(HOUR);
    const e = await enrol(user, ctxOf(user), 'E');
    expect(await activeIdsOf(user)).toEqual([c.grantId, d.grantId, e.grantId].sort());
    expect((await grantOf(b.grantId)).revokedReason).toBe('replaced');
  });

  it('keeps one grant per session across methods: a PIN enrolment replaces the session’s fingerprint grant, and back', async () => {
    const user = makeUser();
    const other = await enrol(user, ctxOf(user), 'other phone');
    advance(HOUR);
    const here = ctxOf(user);
    const fingerprint = await enrol(user, here, 'here');
    advance(1000);
    const pin = await enrolPin(user, here, 'here');
    expect(await activeIdsOf(user)).toEqual([other.grantId, pin.grantId].sort());
    expect((await grantOf(fingerprint.grantId)).revokedReason).toBe('replaced');
    advance(1000);
    const again = await enrol(user, here, 'here');
    expect(await activeIdsOf(user)).toEqual([other.grantId, again.grantId].sort());
    expect((await grantOf(pin.grantId)).revokedReason).toBe('replaced');
  });

  it('replaces, at a fourth grant, the active one least recently in contact — not the first enrolled', async () => {
    expect(OFFLINE_GRANTS_PER_ACCOUNT).toBe(3);
    const user = makeUser();
    const a = await enrol(user, ctxOf(user), 'A');
    advance(HOUR);
    const b = await enrol(user, ctxOf(user), 'B');
    advance(HOUR);
    const c = await enrol(user, ctxOf(user), 'C');
    advance(HOUR);
    // A, the first enrolled, is the one in daily use.
    await service.renew(a.ctx, a.grantId, a.checkSecret);
    advance(HOUR);
    const d = await enrol(user, ctxOf(user), 'D');

    expect(await activeIdsOf(user)).toEqual([a.grantId, c.grantId, d.grantId].sort());
    const replaced = await grantOf(b.grantId);
    expect(replaced.revokedReason).toBe('replaced');
    expect(String(replaced.revokedBy)).toBe(String(user._id));
    expect(revokedRows(b.grantId).map(reasonOf)).toEqual(['replaced']);
  });

  it('never replaces the grant it is issuing, even when the other three were contacted after it', async () => {
    // Renews landing between the new grant's write and the cap leave it the least recently
    // contacted of the four; here the clock puts it there.
    const user = makeUser();
    const start = nowMs;
    const olds = [];
    for (const hours of [1, 2, 3]) {
      nowMs = start + hours * HOUR;
      olds.push(await enrol(user));
    }
    nowMs = start;
    const fresh = await enrol(user);
    expect(await activeIdsOf(user)).toEqual(
      [fresh.grantId, olds[1]?.grantId, olds[2]?.grantId].sort(),
    );
    expect((await grantOf(olds[0]?.grantId ?? '')).revokedReason).toBe('replaced');
  });

  it('counts only unrevoked, unexpired grants toward three', async () => {
    const user = makeUser();
    const old = await enrol(user, ctxOf(user), 'expired');
    const removed = await enrol(user, ctxOf(user), 'removed');
    await service.revoke(removed.ctx, removed.grantId);
    advance(MAX + HOUR);
    const c = await enrol(user);
    advance(1000);
    const d = await enrol(user);
    advance(1000);
    const e = await enrol(user);
    expect(await activeIdsOf(user)).toEqual([c.grantId, d.grantId, e.grantId].sort());
    // The expired grant was not counted, so nothing was replaced, and it is left as it was.
    expect((await grantOf(old.grantId)).revokedAt).toBeNull();
    expect(world.audit.filter((row) => reasonOf(row) === 'replaced')).toEqual([]);
  });

  it('keeps three when two issues race for the last place: both new grants, the oldest replaced', async () => {
    const user = makeUser();
    const olds = [];
    for (const label of ['o1', 'o2', 'o3']) {
      olds.push(await enrol(user, ctxOf(user), label));
      advance(HOUR);
    }
    const [x, y] = await Promise.all([
      enrol(user, ctxOf(user), 'X'),
      enrol(user, ctxOf(user), 'Y'),
    ]);

    expect(await activeIdsOf(user)).toEqual([olds[2]?.grantId, x.grantId, y.grantId].sort());
    for (const replaced of olds.slice(0, 2)) {
      const id = replaced.grantId;
      expect((await grantOf(id)).revokedReason).toBe('replaced');
      // Picked by both issues, revoked by one: one reason, one audit row.
      expect(revokedRows(id)).toHaveLength(1);
    }
  });

  // One session is one phone's storage, which holds one copy (§3.8). A retried enrolment whose
  // answers were lost leaves grants whose secret no phone holds; they must not take the places of
  // the person's other phones.
  it('replaces the same session’s earlier grants, so a retried enrolment empties no other phone', async () => {
    const user = makeUser();
    const phoneA = await enrol(user, ctxOf(user), 'A');
    advance(HOUR);
    const phoneB = await enrol(user, ctxOf(user), 'B');
    advance(HOUR);
    const here = ctxOf(user);
    const lost1 = await enrol(user, here, 'C');
    advance(1000);
    const lost2 = await enrol(user, here, 'C');
    advance(1000);
    const kept = await enrol(user, here, 'C');

    expect(await activeIdsOf(user)).toEqual([phoneA.grantId, phoneB.grantId, kept.grantId].sort());
    for (const lost of [lost1, lost2]) {
      const grant = await grantOf(lost.grantId);
      expect(grant.revokedReason).toBe('replaced');
      expect(String(grant.revokedBy)).toBe(String(user._id));
      expect(revokedRows(lost.grantId).map(reasonOf)).toEqual(['replaced']);
    }
  });

  // Two issues from one session overlapping: a retry that lands while the first is still running
  // on the server, or a double submit. Each reads the database for its session and for its cap,
  // so one can count the other's grant before either is replaced; a session counts once.
  it('lets no other phone be replaced when a retry lands while the first issue is still running', async () => {
    const user = makeUser();
    const e1 = await enrol(user, ctxOf(user), 'E1');
    advance(HOUR);
    const e2 = await enrol(user, ctxOf(user), 'E2');
    advance(HOUR);
    const here = ctxOf(user);
    const input = await passkeyInput(user, 'C');
    const issueHere = () => actingAs(here.userId, () => service.issue(here, input));

    // The first has written its grant and kept it (nothing else in its session yet); its cap is
    // read once the retry, sent a second later, has written its own.
    const capRead = holdNextCapRead();
    const first = issueHere();
    await capRead.reached;
    advance(1000);
    const retryWritten = holdAfterInsert();
    const second = issueHere();
    await retryWritten.reached;
    capRead.release();
    const lost = await first;
    retryWritten.release();
    const retried = await second;

    expect(await activeIdsOf(user)).toEqual([e1.grantId, e2.grantId, retried.grantId].sort());
    expect((await grantOf(lost.grantId)).revokedReason).toBe('replaced');
    expect(world.audit.filter((row) => reasonOf(row) === 'replaced')).toHaveLength(1);
  });

  it('leaves one grant and replaces no other phone when two issues are sent together', async () => {
    const user = makeUser();
    const e1 = await enrol(user, ctxOf(user), 'E1');
    advance(HOUR);
    const e2 = await enrol(user, ctxOf(user), 'E2');
    advance(HOUR);
    const here = ctxOf(user);
    const input = await passkeyInput(user, 'C');
    const issueHere = () => actingAs(here.userId, () => service.issue(here, input));

    // Both written before either reads its session or its cap.
    const firstWritten = holdAfterInsert();
    const first = issueHere();
    await firstWritten.reached;
    const secondWritten = holdAfterInsert();
    const second = issueHere();
    await secondWritten.reached;
    firstWritten.release();
    const a = await first;
    secondWritten.release();
    const b = await second;

    // Begun at the same instant: the later `_id` stays.
    const [earlier, later] = [a.grantId, b.grantId].sort();
    expect(await activeIdsOf(user)).toEqual([e1.grantId, e2.grantId, later].sort());
    expect((await grantOf(earlier ?? '')).revokedReason).toBe('replaced');
  });

  it('keeps the retry whose answer the phone holds when the first issue stalls before its insert', async () => {
    const user = makeUser();
    const here = ctxOf(user);
    const input = await passkeyInput(user, 'C');
    // The first issue stalls at its passkey check, before its insert. The retry, sent once the
    // first had failed on the phone, is answered; the stalled insert lands after it, with the
    // later `_id`.
    let stall!: () => void;
    const stalled = new Promise<void>((resolve) => {
      stall = resolve;
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const real = PasskeyModel.exists.bind(PasskeyModel);
    vi.spyOn(PasskeyModel, 'exists').mockImplementationOnce(
      (filter) =>
        ({
          exec: async () => {
            stall();
            await released;
            return real(filter).exec();
          },
        }) as unknown as ReturnType<typeof PasskeyModel.exists>,
    );
    const first = actingAs(here.userId, () => service.issue(here, input));
    await stalled;
    advance(1000);
    const answered = await actingAs(here.userId, () => service.issue(here, input));
    advance(1000);
    release();
    const lost = await first;
    expect(lost.grantId > answered.grantId).toBe(true);

    // The grant whose answer the phone holds stays, and its check keeps the copy.
    expect(await activeIdsOf(user)).toEqual([answered.grantId]);
    expect((await grantOf(lost.grantId)).revokedReason).toBe('replaced');
    const checked = await service.check({
      grantId: answered.grantId,
      checkSecret: answered.checkSecret,
    });
    expect(checked.action).toBe('keep');
  });

  // TOCTOU: the hooks find the grants to revoke, and that find can run before an issue's insert
  // lands. Each hook changes its own row first (the passkey deleted, the session closed), so the
  // issue reads those rows again after its insert.
  it('revokes the new grant when its passkey was removed between the check and the insert', async () => {
    const user = makeUser();
    const credentialId = await addPasskey(user);
    const real = PasskeyModel.exists.bind(PasskeyModel);
    // The issue's own check sees the passkey; `removeOne` deletes it before the insert, and its
    // `revokeForCredential` finds nothing to revoke.
    vi.spyOn(PasskeyModel, 'exists').mockImplementationOnce(
      (filter) =>
        ({
          exec: async () => {
            const found = await real(filter).exec();
            await PasskeyModel.deleteOne({ credentialId }).exec();
            return found;
          },
        }) as unknown as ReturnType<typeof PasskeyModel.exists>,
    );
    const issued = await actingAs(String(user._id), () =>
      service.issue(ctxOf(user), {
        deviceLabel: 'iPhone',
        unlockMethod: 'passkey',
        boundCredentialId: credentialId,
      }),
    );
    expect(await PasskeyModel.exists({ credentialId }).exec()).toBeNull();
    const grant = await grantOf(issued.grantId);
    expect(grant.revokedReason).toBe('passkey-removed');
    expect(grant.revokedBy).toBeNull();
    expect(revokedRows(issued.grantId)[0]?.actor).toEqual({ userId: null, ...ACTOR });
  });

  it.each(['admin-force-logout', 'password-changed', 'user-revoked'])(
    'revokes the new grant when its session was closed as %s meanwhile, with that reason',
    async (reason) => {
      const user = makeUser();
      const ctx = ctxOf(user);
      await closedSession(ctx, reason);
      const { grantId } = await enrol(user, ctx);
      const grant = await grantOf(grantId);
      expect(grant.revokedReason).toBe(reason);
      expect(grant.revokedBy).toBeNull();
      expect(revokedRows(grantId)[0]?.actor).toEqual({ userId: null, ...ACTOR });
    },
  );

  it.each(['logout', 'idle-timeout', 'refresh-reuse'])(
    'keeps the new grant when its session closed as %s meanwhile, as that close does',
    async (reason) => {
      const user = makeUser();
      const ctx = ctxOf(user);
      await closedSession(ctx, reason);
      const { grantId } = await enrol(user, ctx);
      expect((await grantOf(grantId)).revokedAt).toBeNull();
    },
  );
});

describe('status() — §3.8’s answer table, in its order', () => {
  it('1. an unknown grant, a purged one, or a wrong secret: wipe, closed, revoking nothing', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    expect(await service.status(null, user)).toEqual(wipe('closed'));
    expect(await service.check({ grantId, checkSecret: otherSecret(checkSecret) })).toEqual(
      wipe('closed'),
    );
    expect(await service.check({ grantId: String(new Types.ObjectId()), checkSecret })).toEqual(
      wipe('closed'),
    );
    await OfflineGrantModel.deleteOne({ _id: grantId }).exec(); // purged by the TTL
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
    expect(world.audit.filter((row) => row.action === 'offlineGrantRevoked')).toEqual([]);
  });

  it('2. an account no longer active: wipe, accountStopped, revoked as user-not-active — before every later row', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    // Every later row holds as well: not eligible, the switch off, expired, permissions changed.
    change(user, { status: 'suspended', employeeId: null });
    world.enabled = false;
    bumpPermissions(user);
    advance(MAX + HOUR);
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('accountStopped'));
    expect((await grantOf(grantId)).revokedReason).toBe('user-not-active');
    expect(revokedRows(grantId).map(reasonOf)).toEqual(['user-not-active']);
  });

  it('2. a deleted account counts as not active', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    world.users.delete(String(user._id));
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('accountStopped'));
    expect((await grantOf(grantId)).revokedReason).toBe('user-not-active');
  });

  it('2. a suspended account answers accountStopped even when a passkey removal revoked its grant first', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    // The suspension's passkey removal reached the grant before the phone came back.
    await service.revokePasskeyBoundForUser(String(user._id), 'user-suspended');
    change(user, { status: 'suspended' });
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('accountStopped'));
    // The first revocation's reason stays.
    expect((await grantOf(grantId)).revokedReason).toBe('user-suspended');
    expect(revokedRows(grantId).map(reasonOf)).toEqual(['user-suspended']);
  });

  it('3. a revoked grant: wipe, closed — before eligibility and the switch', async () => {
    const user = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    await service.revoke(ctx, grantId);
    change(user, { employeeId: null });
    world.enabled = false;
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('user-revoked');
  });

  it.each([
    ['no employee any more', { employeeId: null }],
    [
      'an external identity now',
      {
        externalSubject: {
          moduleId: 'gold',
          subjectType: 'customer',
          subjectId: new Types.ObjectId(),
        },
      },
    ],
  ])(
    '4. no longer eligible (%s): wipe, closed, revoked as not-eligible — before the switch',
    async (_label, over) => {
      const user = makeUser();
      const { grantId, checkSecret } = await enrol(user);
      change(user, over);
      world.enabled = false;
      expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
      expect((await grantOf(grantId)).revokedReason).toBe('not-eligible');
      expect(revokedRows(grantId).map(reasonOf)).toEqual(['not-eligible']);
    },
  );

  it('5. the switch off: wipe, closed, revoked as offline-disabled — before expiry', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    world.enabled = false;
    advance(MAX + HOUR);
    bumpPermissions(user);
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('offline-disabled');
    // Turning it back on restores nothing: the grant stays revoked.
    world.enabled = true;
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
  });

  it('6. the server’s now past expiresAt: keep, expired — at expiresAt itself, not yet', async () => {
    const user = makeUser();
    const { grantId, checkSecret, expiresAt } = await enrol(user);
    advance(MAX);
    expect(await service.check({ grantId, checkSecret })).toEqual(keep({ expiresAt }));
    advance(1);
    expect(await service.check({ grantId, checkSecret })).toEqual(
      keep({ expiresAt, expired: true }),
    );
    expect((await grantOf(grantId)).revokedAt).toBeNull();
  });

  it('6–7. expired and changed permissions are each reported, together when both hold', async () => {
    const user = makeUser();
    const { grantId, checkSecret, expiresAt } = await enrol(user);
    advance(MAX + HOUR);
    bumpPermissions(user);
    expect(await service.check({ grantId, checkSecret })).toEqual(
      keep({ expiresAt, expired: true, permissionsChanged: true }),
    );
  });

  it('7. the person’s permission version moved since the last renew: keep, permissionsChanged', async () => {
    const user = makeUser();
    const { grantId, checkSecret, expiresAt } = await enrol(user);
    bumpPermissions(user);
    expect(await service.check({ grantId, checkSecret })).toEqual(
      keep({ expiresAt, permissionsChanged: true }),
    );
  });

  it('8. otherwise: keep, with the grant’s own expiry', async () => {
    const user = makeUser();
    const { grantId, checkSecret, expiresAt } = await enrol(user);
    advance(5 * HOUR);
    expect(await service.check({ grantId, checkSecret })).toEqual(keep({ expiresAt }));
  });
});

describe('check', () => {
  it('never moves lastContactAt, expiresAt, the permission version or the session', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    const before = await grantOf(grantId);
    for (const step of [HOUR, 10 * HOUR, MAX]) {
      advance(step);
      bumpPermissions(user);
      await actingAs(null, () => service.check({ grantId, checkSecret }));
    }
    const after = await grantOf(grantId);
    expect(after).toEqual(before);
  });

  it('answers a wrong secret and an unknown id exactly as it answers a revoked grant', async () => {
    const user = makeUser();
    const live = await enrol(user);
    const revoked = await enrol(user);
    await service.revoke(revoked.ctx, revoked.grantId);
    const answers = [
      await service.check({ grantId: live.grantId, checkSecret: otherSecret(live.checkSecret) }),
      await service.check({ grantId: String(new Types.ObjectId()), checkSecret: live.checkSecret }),
      await service.check({ grantId: revoked.grantId, checkSecret: revoked.checkSecret }),
      // The other grant's secret opens nothing here either.
      await service.check({ grantId: live.grantId, checkSecret: revoked.checkSecret }),
    ];
    for (const answer of answers) expect(answer).toEqual(wipe('closed'));
    expect((await grantOf(live.grantId)).revokedAt).toBeNull();
  });

  it('compares the stored SHA-256 in constant time, and takes one spelling of the secret only', async () => {
    const user = makeUser();
    const { grantId, checkSecret, expiresAt } = await enrol(user);
    vi.mocked(timingSafeEqual).mockClear();
    expect(await service.check({ grantId, checkSecret })).toEqual(keep({ expiresAt }));
    expect(timingSafeEqual).toHaveBeenCalledTimes(1);

    // A miss on an unknown grant still compares.
    vi.mocked(timingSafeEqual).mockClear();
    await service.check({ grantId: String(new Types.ObjectId()), checkSecret });
    expect(timingSafeEqual).toHaveBeenCalledTimes(1);

    // The same 32 bytes spelled another way: refused, and nothing changes.
    const alias = sameBytesOtherSpelling(checkSecret);
    expect(alias).not.toBe(checkSecret);
    expect(Buffer.from(alias, 'base64url').equals(Buffer.from(checkSecret, 'base64url'))).toBe(
      true,
    );
    expect(await service.check({ grantId, checkSecret: alias, wiped: true })).toEqual(
      wipe('closed'),
    );
    expect((await grantOf(grantId)).revokedAt).toBeNull();
  });

  it('wiped: revokes an active grant as wiped-on-device, its owner the actor', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    advance(HOUR);
    const answer = await actingAs(null, () => service.check({ grantId, checkSecret, wiped: true }));
    expect(answer).toEqual(wipe('closed'));
    const grant = await grantOf(grantId);
    expect(grant.revokedReason).toBe('wiped-on-device');
    expect(grant.revokedAt?.getTime()).toBe(nowMs);
    expect(String(grant.revokedBy)).toBe(String(user._id));
    expect(grant.purgeAt.getTime()).toBe(nowMs + 30 * DAY);
    const [row] = revokedRows(grantId);
    expect(reasonOf(row)).toBe('wiped-on-device');
    expect(row?.actor).toEqual({ userId: String(user._id), ...ACTOR });
  });

  it('wiped: revokes an expired, unrevoked grant too', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    advance(MAX + DAY);
    expect(await service.check({ grantId, checkSecret, wiped: true })).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('wiped-on-device');
  });

  it('wiped: changes nothing on a grant already revoked, nor with a wrong secret', async () => {
    const user = makeUser();
    const revoked = await enrol(user);
    await service.revokeAllForUser(String(user._id), 'admin-force-logout');
    const rowsBefore = world.audit.length;
    expect(
      await service.check({
        grantId: revoked.grantId,
        checkSecret: revoked.checkSecret,
        wiped: true,
      }),
    ).toEqual(wipe('closed'));
    expect((await grantOf(revoked.grantId)).revokedReason).toBe('admin-force-logout');

    const live = await enrol(user);
    const rowsLive = world.audit.length;
    expect(
      await service.check({
        grantId: live.grantId,
        checkSecret: otherSecret(live.checkSecret),
        wiped: true,
      }),
    ).toEqual(wipe('closed'));
    expect((await grantOf(live.grantId)).revokedAt).toBeNull();
    expect(world.audit.length - rowsLive).toBe(0);
    expect(rowsLive - rowsBefore).toBe(1); // only the second grant's issue
  });

  it('wiped from a stopped account: answered accountStopped, the account’s reason recorded first', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    change(user, { status: 'archived' });
    expect(await service.check({ grantId, checkSecret, wiped: true })).toEqual(
      wipe('accountStopped'),
    );
    expect(revokedRows(grantId).map(reasonOf)).toEqual(['user-not-active']);
  });
});

describe('renew', () => {
  // Security architecture §5: no one is the actor when the grant's own contact found the account
  // stopped, no longer eligible or the switch off — also inside a renew, whose request actor is
  // the caller, who decided nothing.
  it.each([
    ['the switch off', 'offline-disabled', () => (world.enabled = false)],
    ['eligibility lost', 'not-eligible', (user: UserDoc) => change(user, { employeeId: null })],
  ])(
    'records no person as the actor of a revocation it finds (%s)',
    async (_label, reason, decide) => {
      const user = makeUser();
      const { grantId, checkSecret, ctx } = await enrol(user);
      decide(user);
      const answer = await actingAs(ctx.userId, () => service.renew(ctx, grantId, checkSecret));
      expect(answer).toEqual(wipe('closed'));
      const grant = await grantOf(grantId);
      expect(grant.revokedReason).toBe(reason);
      expect(grant.revokedBy).toBeNull();
      expect(revokedRows(grantId)[0]?.actor).toEqual({ userId: null, ...ACTOR });
    },
  );

  it('answers wipe when the session it moves the grant to was closed meanwhile by a revoking decision', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    // The person closes the new session from another phone while this renew is in flight: the
    // hook's find by `sessionId` ran before the renew moved the grant there.
    const later = ctxOf(user);
    await closedSession(later, 'user-revoked');
    const answer = await actingAs(later.userId, () => service.renew(later, grantId, checkSecret));
    expect(answer).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('user-revoked');

    // A close that keeps grants (the inactivity rule) changes nothing.
    const other = await enrol(user);
    const idle = ctxOf(user);
    await closedSession(idle, 'idle-timeout');
    const kept = await actingAs(idle.userId, () =>
      service.renew(idle, other.grantId, other.checkSecret),
    );
    expect(kept.action).toBe('keep');
  });

  it('is refused without the grant’s secret, and for another account’s grant', async () => {
    const user = makeUser();
    const colleague = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    const before = await grantOf(grantId);
    advance(HOUR);
    expect(await service.renew(ctx, grantId, otherSecret(checkSecret))).toEqual(wipe('closed'));
    expect(await service.renew(ctxOf(colleague), grantId, checkSecret)).toEqual(wipe('closed'));
    expect(await grantOf(grantId)).toEqual(before);
  });

  it('slides the 72 hours by the server’s clock, and takes the current permission version and session', async () => {
    const user = makeUser();
    const { grantId, checkSecret } = await enrol(user);
    advance(40 * HOUR);
    const later = ctxOf(user); // the same phone, signed in again: a new session
    const answer = await actingAs(later.userId, () => service.renew(later, grantId, checkSecret));
    expect(answer).toEqual(keep({ expiresAt: new Date(nowMs + MAX).toISOString() }));
    const grant = await grantOf(grantId);
    expect(grant.lastContactAt.getTime()).toBe(nowMs);
    expect(grant.expiresAt.getTime()).toBe(nowMs + MAX);
    expect(grant.purgeAt.getTime()).toBe(nowMs + MAX + 30 * DAY);
    expect(String(grant.sessionId)).toBe(later.sessionId);
    // Renewals are not audited: `lastContactAt` is their record.
    expect(world.audit.filter((row) => row.action !== 'offlineGrantIssued')).toEqual([]);
  });

  it('reports changed permissions once: the renew takes the new version, a check does not', async () => {
    const user = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    bumpPermissions(user);
    expect((await service.check({ grantId, checkSecret })).permissionsChanged).toBe(true);
    expect((await service.check({ grantId, checkSecret })).permissionsChanged).toBe(true);
    expect((await service.renew(ctx, grantId, checkSecret)).permissionsChanged).toBe(true);
    expect((await grantOf(grantId)).permissionVersion).toBe(user.security.permissionVersion);
    expect((await service.renew(ctx, grantId, checkSecret)).permissionsChanged).toBe(false);
    expect((await service.check({ grantId, checkSecret })).permissionsChanged).toBe(false);
  });

  it('renews an expired grant, saying it had expired', async () => {
    const user = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    advance(MAX + 5 * HOUR);
    expect(await service.renew(ctx, grantId, checkSecret)).toEqual(
      keep({ expiresAt: new Date(nowMs + MAX).toISOString(), expired: true }),
    );
    expect((await grantOf(grantId)).expiresAt.getTime()).toBe(nowMs + MAX);
    expect(await service.check({ grantId, checkSecret })).toEqual(
      keep({ expiresAt: new Date(nowMs + MAX).toISOString() }),
    );
  });

  it('renewing an expired grant while three others are active replaces the least recently contacted', async () => {
    const user = makeUser();
    const phone = await enrol(user, ctxOf(user), 'expired phone');
    advance(MAX + HOUR);
    const b = await enrol(user, ctxOf(user), 'B');
    advance(HOUR);
    const c = await enrol(user, ctxOf(user), 'C');
    advance(HOUR);
    const d = await enrol(user, ctxOf(user), 'D');
    advance(HOUR);
    await service.renew(b.ctx, b.grantId, b.checkSecret); // B is in daily use
    advance(HOUR);

    expect((await service.renew(phone.ctx, phone.grantId, phone.checkSecret)).action).toBe('keep');
    expect(await activeIdsOf(user)).toEqual([phone.grantId, b.grantId, d.grantId].sort());
    expect((await grantOf(c.grantId)).revokedReason).toBe('replaced');
  });

  it('renewing an expired grant with fewer than three others replaces nothing', async () => {
    const user = makeUser();
    const phone = await enrol(user);
    advance(MAX + HOUR);
    const b = await enrol(user);
    const c = await enrol(user);
    await service.renew(phone.ctx, phone.grantId, phone.checkSecret);
    expect(await activeIdsOf(user)).toEqual([phone.grantId, b.grantId, c.grantId].sort());
  });

  it('never revives a revoked grant', async () => {
    const user = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    await service.revoke(ctx, grantId);
    const before = await grantOf(grantId);
    advance(HOUR);
    expect(await service.renew(ctx, grantId, checkSecret)).toEqual(wipe('closed'));
    expect(await grantOf(grantId)).toEqual(before);
  });

  it('never revives a grant revoked while the renew is under way', async () => {
    const user = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    const before = await grantOf(grantId);
    const decide = service.status.bind(service);
    // The administrator's force sign-out lands after the renew read `keep`, before it writes.
    vi.spyOn(service, 'status').mockImplementationOnce(async (...args) => {
      const answer = await decide(...args);
      await service.revokeAllForUser(String(user._id), 'admin-force-logout');
      return answer;
    });
    advance(HOUR);
    expect(await service.renew(ctx, grantId, checkSecret)).toEqual(wipe('closed'));
    const after = await grantOf(grantId);
    expect(after.revokedReason).toBe('admin-force-logout');
    expect(after.lastContactAt).toEqual(before.lastContactAt);
    expect(after.expiresAt).toEqual(before.expiresAt);
  });

  it('revokes at the renew what status() revokes (the switch off), and extends nothing', async () => {
    const user = makeUser();
    const { grantId, checkSecret, ctx } = await enrol(user);
    world.enabled = false;
    advance(HOUR);
    expect(await service.renew(ctx, grantId, checkSecret)).toEqual(wipe('closed'));
    const grant = await grantOf(grantId);
    expect(grant.revokedReason).toBe('offline-disabled');
    expect(grant.expiresAt.getTime()).toBe(nowMs - HOUR + MAX);
  });
});

describe('list and revoke', () => {
  it('lists the caller’s own active grants, most recently in contact first, marking this session’s', async () => {
    const user = makeUser();
    const colleague = makeUser();
    const here = ctxOf(user);
    const thisPhone = await enrol(user, here, 'this phone');
    advance(HOUR);
    const tablet = await enrol(user, ctxOf(user), 'tablet');
    const gone = await enrol(user, ctxOf(user), 'removed');
    await service.revoke(gone.ctx, gone.grantId);
    await enrol(colleague);
    advance(HOUR);
    await service.renew(here, thisPhone.grantId, thisPhone.checkSecret);

    const listed = await service.list(here);
    expect(listed.map((grant) => [grant.deviceLabel, grant.current])).toEqual([
      ['this phone', true],
      ['tablet', false],
    ]);
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual(
      [
        'createdAt',
        'current',
        'deviceLabel',
        'expiresAt',
        'id',
        'lastContactAt',
        'unlockMethod',
      ].sort(),
    );
    expect(listed[1]).toEqual({
      id: tablet.grantId,
      deviceLabel: 'tablet',
      unlockMethod: 'passkey',
      createdAt: new Date(nowMs - HOUR).toISOString(),
      lastContactAt: new Date(nowMs - HOUR).toISOString(),
      expiresAt: tablet.expiresAt,
      current: false,
    });
    // An expired grant is no longer active, so no longer listed.
    advance(MAX);
    expect((await service.list(here)).map((grant) => grant.deviceLabel)).toEqual(['this phone']);
  });

  it('revokes the caller’s own grant as user-revoked, saying whose session it was', async () => {
    const user = makeUser();
    const here = ctxOf(user);
    const mine = await enrol(user, here);
    const other = await enrol(user, ctxOf(user), 'lost phone');

    expect(await actingAs(here.userId, () => service.revoke(here, other.grantId))).toEqual({
      revoked: true,
      current: false,
      sessionId: other.ctx.sessionId,
    });
    const grant = await grantOf(other.grantId);
    expect(grant.revokedReason).toBe('user-revoked');
    expect(String(grant.revokedBy)).toBe(here.userId);
    expect(revokedRows(other.grantId).map(reasonOf)).toEqual(['user-revoked']);

    expect(await service.revoke(here, mine.grantId)).toEqual({
      revoked: true,
      current: true,
      sessionId: here.sessionId,
    });
  });

  it('answers a grant already revoked as done, keeping its first reason', async () => {
    const user = makeUser();
    const { grantId, ctx } = await enrol(user);
    await service.revokeAllForUser(String(user._id), 'admin-totp-reset');
    expect((await service.revoke(ctx, grantId)).revoked).toBe(false);
    expect((await grantOf(grantId)).revokedReason).toBe('admin-totp-reset');
    expect(revokedRows(grantId)).toHaveLength(1);
  });

  it('does not find another account’s grant, or an unknown one', async () => {
    const user = makeUser();
    const colleague = makeUser();
    const theirs = await enrol(colleague);
    for (const id of [theirs.grantId, String(new Types.ObjectId()), 'not-an-id']) {
      expect((await failure(service.revoke(ctxOf(user), id))).status, id).toBe(404);
    }
    expect((await grantOf(theirs.grantId)).revokedAt).toBeNull();
  });
});

describe('hooks: decisions about a phone or an account, made elsewhere', () => {
  const admin = String(new Types.ObjectId());

  it('revokeForSession: the grant that session last issued or renewed, and no other', async () => {
    const user = makeUser();
    const closed = await enrol(user);
    const other = await enrol(user);
    expect(
      await actingAs(String(user._id), () =>
        service.revokeForSession(String(user._id), closed.ctx.sessionId, 'user-revoked'),
      ),
    ).toBe(1);
    expect((await grantOf(closed.grantId)).revokedReason).toBe('user-revoked');
    expect((await grantOf(other.grantId)).revokedAt).toBeNull();
    // Another account's id never reaches it.
    const colleague = makeUser();
    expect(
      await service.revokeForSession(String(colleague._id), other.ctx.sessionId, 'user-revoked'),
    ).toBe(0);
    expect((await grantOf(other.grantId)).revokedAt).toBeNull();
  });

  it('revokeAllForUser: every grant of the account with the reason given — expired ones too, and no one else’s', async () => {
    const user = makeUser();
    const colleague = makeUser();
    const expired = await enrol(user);
    advance(MAX + HOUR);
    const live = await enrol(user);
    const theirs = await enrol(colleague);
    expect(
      await actingAs(admin, () => service.revokeAllForUser(String(user._id), 'admin-force-logout')),
    ).toBe(2);
    for (const id of [expired.grantId, live.grantId]) {
      const grant = await grantOf(id);
      expect(grant.revokedReason).toBe('admin-force-logout');
      expect(String(grant.revokedBy)).toBe(admin);
      expect(revokedRows(id).map(reasonOf)).toEqual(['admin-force-logout']);
    }
    expect((await grantOf(theirs.grantId)).revokedAt).toBeNull();
    // Run again (a second handler, a retry): nothing more, and the first reason stays.
    expect(await service.revokeAllForUser(String(user._id), 'user-suspended')).toBe(0);
    expect((await grantOf(live.grantId)).revokedReason).toBe('admin-force-logout');
  });

  it('revokeAllExceptSession: every grant but the one linked to the session that changed the password', async () => {
    const user = makeUser();
    const here = ctxOf(user);
    const kept = await enrol(user, here);
    const elsewhere = await enrol(user);
    const another = await enrol(user);
    expect(
      await service.revokeAllExceptSession(String(user._id), here.sessionId, 'password-changed'),
    ).toBe(2);
    expect((await grantOf(kept.grantId)).revokedAt).toBeNull();
    for (const id of [elsewhere.grantId, another.grantId]) {
      expect((await grantOf(id)).revokedReason).toBe('password-changed');
    }
  });

  it('revokeForCredential: the grants bound to the removed passkey, by its credential id', async () => {
    const user = makeUser();
    const bound = await enrol(user);
    const other = await enrol(user);
    const passkey = await PasskeyModel.findOne({ credentialId: bound.credentialId }).lean().exec();
    // The passkey's own `_id` is not the binding.
    expect(await service.revokeForCredential(String(passkey?._id), 'passkey-removed')).toBe(0);
    expect(await service.revokeForCredential(bound.credentialId, 'passkey-removed')).toBe(1);
    expect((await grantOf(bound.grantId)).revokedReason).toBe('passkey-removed');
    expect((await grantOf(other.grantId)).revokedAt).toBeNull();
  });

  it('revokePasskeyBoundForUser: every passkey grant of the account, never a PIN grant', async () => {
    const user = makeUser();
    const one = await enrol(user);
    const two = await enrol(user);
    // A PIN grant (slice S3b) names no passkey; written directly, since issue refuses it today.
    const pin = await OfflineGrantModel.create({
      ...(await grantOf(one.grantId)),
      _id: new Types.ObjectId(),
      unlockMethod: 'pin',
      boundCredentialId: null,
    });
    expect(await service.revokePasskeyBoundForUser(String(user._id), 'admin-password-reset')).toBe(
      2,
    );
    for (const id of [one.grantId, two.grantId]) {
      expect((await grantOf(id)).revokedReason).toBe('admin-password-reset');
    }
    expect((await grantOf(String(pin._id))).revokedAt).toBeNull();
    // …which the account-wide hook reaches.
    expect(await service.revokeAllForUser(String(user._id), 'admin-password-reset')).toBe(1);
  });

  it('records an administrator’s password reset the same whichever hook runs first, once per grant', async () => {
    for (const order of ['passkeys first', 'sessions first'] as const) {
      const user = makeUser();
      const { grantId } = await enrol(user);
      const id = String(user._id);
      const hooks = [
        () => service.revokePasskeyBoundForUser(id, 'admin-password-reset'),
        () => service.revokeAllForUser(id, 'admin-password-reset'),
      ];
      if (order === 'sessions first') hooks.reverse();
      await Promise.all(hooks.map((hook) => actingAs(admin, hook)));
      expect((await grantOf(grantId)).revokedReason, order).toBe('admin-password-reset');
      expect(revokedRows(grantId), order).toHaveLength(1);
    }
  });

  it('takes no malformed id as a wider filter', async () => {
    const user = makeUser();
    const { grantId } = await enrol(user);
    expect(await service.revokeAllForUser('', 'x')).toBe(0);
    expect(await service.revokeForSession(String(user._id), 'nope', 'x')).toBe(0);
    expect(await service.revokePasskeyBoundForUser('nope', 'x')).toBe(0);
    expect(await service.revokeForCredential('', 'x')).toBe(0);
    expect((await grantOf(grantId)).revokedAt).toBeNull();
  });
});

describe('offeredTo — MeDto.offlineEnabled', () => {
  it('is true only with the switch on, an employee behind the account and no external identity', async () => {
    expect(await service.offeredTo(makeUser())).toBe(true);
    expect(await service.offeredTo(makeUser({ employeeId: null }))).toBe(false);
    expect(
      await service.offeredTo(
        makeUser({
          externalSubject: {
            moduleId: 'gold',
            subjectType: 'customer',
            subjectId: new Types.ObjectId(),
          },
        }),
      ),
    ).toBe(false);
    world.enabled = false;
    expect(await service.offeredTo(makeUser())).toBe(false);
  });
});

// OM10 as built (the owner's decision of 2026-12-02): there is no staging, so the phone QA runs in
// production on the owner's own test accounts, with the switch off for every other employee.
// `isSwitchedOnFor` is the one place the switch is read; these hold the offer, the issue, the check
// and the renew to the same answer for one account.
describe('the switch for one account — auth.offline.pilotAccounts', () => {
  const pilot = (over: Bag = {}) => makeUser({ username: 'pilot.one', ...over });
  const colleague = () => makeUser({ username: 'colleague.two' });

  /** Offered, issued, kept at the check and at the renew: everything the switch on gives. */
  const expectSwitchedOn = async (user: UserDoc): Promise<void> => {
    expect(await service.offeredTo(user)).toBe(true);
    const { grantId, checkSecret, ctx, expiresAt } = await enrol(user);
    expect(await service.check({ grantId, checkSecret })).toEqual(keep({ expiresAt }));
    advance(HOUR);
    expect(await service.renew(ctx, grantId, checkSecret)).toEqual(
      keep({ expiresAt: new Date(nowMs + MAX).toISOString() }),
    );
    expect((await grantOf(grantId)).revokedAt).toBeNull();
  };

  /** Not offered, issue refused and nothing written: everything the switch off gives. */
  const expectSwitchedOff = async (user: UserDoc): Promise<void> => {
    expect(await service.offeredTo(user)).toBe(false);
    const before = await OfflineGrantModel.countDocuments({ userId: user._id }).exec();
    expect(await failure(service.issue(ctxOf(user), await passkeyInput(user)))).toEqual({
      code: ErrorCodes.AUTH_OFFLINE_DISABLED,
      status: 403,
    });
    expect(await OfflineGrantModel.countDocuments({ userId: user._id }).exec()).toBe(before);
  };

  it('the switch on: every eligible account, as today — the list is not even read', async () => {
    world.pilots = ['someone.else'];
    await expectSwitchedOn(colleague());
    expect(world.settingReads).not.toContain('auth.offline.pilotAccounts');
  });

  it('the switch off and the account listed: exactly as if the switch were on', async () => {
    world.enabled = false;
    world.pilots = ['pilot.one'];
    await expectSwitchedOn(pilot());
  });

  it('the switch off and the account not listed: exactly today’s switch off', async () => {
    const user = colleague();
    // A grant from before: the switch was on when this phone enrolled.
    const { grantId, checkSecret } = await enrol(user);
    world.enabled = false;
    world.pilots = ['pilot.one'];
    await expectSwitchedOff(user);
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('offline-disabled');
  });

  it('the switch off and the list empty: exactly today’s switch off, for a would-be pilot too', async () => {
    const user = pilot();
    const { grantId, checkSecret } = await enrol(user);
    world.enabled = false;
    world.pilots = [];
    await expectSwitchedOff(user);
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('offline-disabled');
  });

  it('matches the username without regard to case, either way round', async () => {
    world.enabled = false;
    world.pilots = ['Pilot.One'];
    await expectSwitchedOn(pilot());
    world.pilots = ['pilot.one'];
    await expectSwitchedOn(pilot({ username: 'PILOT.ONE' }));
  });

  it('never takes an account without a username for a pilot', async () => {
    world.enabled = false;
    world.pilots = ['pilot.one'];
    await expectSwitchedOff(makeUser());
    await expectSwitchedOff(makeUser({ username: null }));
  });

  it('still refuses a listed account that is not eligible (§3.2), and wipes it as not-eligible', async () => {
    world.enabled = false;
    world.pilots = ['pilot.one', 'pilot.gold'];
    const noEmployee = pilot({ employeeId: null });
    expect(await service.offeredTo(noEmployee)).toBe(false);
    expect(
      (await failure(service.issue(ctxOf(noEmployee), await passkeyInput(noEmployee)))).code,
    ).toBe(ErrorCodes.AUTH_OFFLINE_NOT_ELIGIBLE);
    const external = makeUser({
      username: 'pilot.gold',
      externalSubject: {
        moduleId: 'gold',
        subjectType: 'customer',
        subjectId: new Types.ObjectId(),
      },
    });
    expect(await service.offeredTo(external)).toBe(false);

    // A listed account that loses its employee is wiped as not eligible, before the switch.
    const user = pilot();
    const { grantId, checkSecret } = await enrol(user);
    change(user, { employeeId: null });
    expect(await service.check({ grantId, checkSecret })).toEqual(wipe('closed'));
    expect((await grantOf(grantId)).revokedReason).toBe('not-eligible');
  });

  it('taken off the list: its grants answer wipe as offline-disabled at the next check and renew, and coming back restores nothing', async () => {
    world.enabled = false;
    world.pilots = ['pilot.one', 'pilot.three'];
    const user = pilot();
    const phone = await enrol(user, ctxOf(user), 'iPhone');
    const tablet = await enrol(user, ctxOf(user), 'Android');
    const other = makeUser({ username: 'pilot.three' });
    const stays = await enrol(other);

    world.pilots = ['pilot.three'];
    // Recorded at the contact, not when the list changed: the server keeps no copy of the list.
    expect((await grantOf(phone.grantId)).revokedAt).toBeNull();
    expect(await service.check(phone)).toEqual(wipe('closed'));
    advance(HOUR);
    expect(
      await actingAs(tablet.ctx.userId, () =>
        service.renew(tablet.ctx, tablet.grantId, tablet.checkSecret),
      ),
    ).toEqual(wipe('closed'));
    for (const { grantId } of [phone, tablet]) {
      const grant = await grantOf(grantId);
      expect(grant.revokedReason).toBe('offline-disabled');
      // No one decided at the contact: the actor is no person, as for the switch off.
      expect(grant.revokedBy).toBeNull();
      expect(revokedRows(grantId).map(reasonOf)).toEqual(['offline-disabled']);
    }
    // The renew extended nothing.
    expect((await grantOf(tablet.grantId)).expiresAt.getTime()).toBe(nowMs - HOUR + MAX);
    // The pilot still listed is untouched.
    expect((await service.check(stays)).action).toBe('keep');

    // Listed again: the revoked grants stay revoked, and the phone enrols again.
    world.pilots = ['pilot.one', 'pilot.three'];
    expect(await service.check(phone)).toEqual(wipe('closed'));
    expect(await service.offeredTo(user)).toBe(true);
  });
});
