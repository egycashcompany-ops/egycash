// The TOTP secret sealed at rest (DB-4, step 1 of 2), end to end through Express, the cache and
// MongoDB: an enrolment stores the secret sealed beside its plaintext and keeps the pending one
// sealed in the cache; a plaintext-only account, as the release before left it, signs in before
// and after the boot seals it; an account with the ref alone — what step 2 leaves — signs in and
// passes both step-ups; a ref that will not open is a server error, while backup codes still sign
// in; the nightly re-wrap moves every sealed secret onto a new key; and no secret reaches the audit
// trail.
//
// Every secret here is drawn by the test (`authenticator.generateSecret()`); the key ring is the
// test runtime's own, with one synthetic key added for the rotation.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { authenticator } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { type Express } from 'express';
import {
  ErrorCodes,
  SettingKeys,
  platformPermissions,
  type IssuedOfflineGrantDto,
  type PasskeyCreationOptionsDto,
  type ScheduledTaskDto,
  type SecretRef,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import {
  pendingTotpContext,
  rotateTotpSecretKeys,
  sealLegacyTotpSecrets,
  totpSecretContext,
} from '../../src/platform/users/totp-secret';
import { settingsService } from '../../src/platform/settings';
import { userSnapshotKey } from '../../src/platform/auth';
import { relyingParty } from '../../src/platform/auth/passkey.service';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { getSecretStore } from '../../src/platform/secrets';
import { cryptoService } from '../../src/platform/crypto';
import { getCache } from '../../src/infrastructure/redis/cache';
import { env } from '../../src/infrastructure/config/env';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { randomBackupCode, sha256 } from '../../src/shared/utils/crypto';
import { type AuthContext } from '../../src/shared/types';
import { SoftAuthenticator } from './helpers/soft-authenticator';
import { freshCode } from './helpers/totp-codes';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let settingsCtx: AuthContext;
const { origin } = relyingParty();
/** Every TOTP secret this file draws, so the last test can look for each in the audit trail. */
const drawn: string[] = [];

const draw = (): string => {
  const secret = authenticator.generateSecret();
  drawn.push(secret);
  return secret;
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-totp-sealed-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Account {
  id: string;
  email: string;
}

let accountSeq = 0;
/** An active employee's account with a password (an employee, so it may use the app offline). */
const makeAccount = async (): Promise<Account> => {
  accountSeq += 1;
  const email = `totp-sealed-${accountSeq}@ecms.local`;
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'ك', en: 'S' },
      locale: 'ar',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const id = String(user._id);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  await UserModel.updateOne({ _id: user._id }, { $set: { employeeId: new Types.ObjectId() } });
  await getCache().del(userSnapshotKey(id));
  return { id, email };
};

/** The stored document as MongoDB holds it — no schema, no defaults. */
const raw = async (id: string) => {
  const doc = await UserModel.collection.findOne({ _id: new Types.ObjectId(id) });
  if (doc === null) throw new Error(`no user ${id}`);
  return doc as unknown as {
    updatedAt: Date;
    security: {
      totp: { enabled: boolean; secret?: string | null; secretRef?: SecretRef | null };
    };
  };
};

/** An enrolment exactly as the release before wrote it: the plaintext, and no `secretRef` key. */
const writeLegacyEnrolment = async (
  id: string,
  secret: string,
  extra: Record<string, unknown> = {},
): Promise<void> => {
  await UserModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    {
      $set: {
        'security.totp': { enabled: true, secret, backupCodeHashes: [], required: false },
        ...extra,
      },
    },
  );
  await getCache().del(userSnapshotKey(id));
};

/** What step 2 leaves: the ref alone, the plaintext path removed (never set to null). */
const dropPlaintext = async (id: string): Promise<void> => {
  await UserModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $unset: { 'security.totp.secret': '' } },
  );
};

const passwordStep = async (email: string) => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: email, password: PASSWORD });
  expect(res.status).toBe(200);
  return res.body.data as { totpRequired: boolean; accessToken?: string; challengeToken?: string };
};

const challenge = (challengeToken: string, code: string) =>
  request(app).post('/api/v1/auth/totp/challenge').send({ challengeToken, code });

/** A full sign-in through the TOTP step; its access token. */
const signInWithCode = async (account: Account, secret: string): Promise<string> => {
  const step = await passwordStep(account.email);
  expect(step.totpRequired).toBe(true);
  const res = await challenge(step.challengeToken ?? '', await freshCode(secret));
  expect(res.status).toBe(200);
  return (res.body.data as { accessToken: string }).accessToken;
};

const loginFailedRows = (userId: string) =>
  AuditLogModel.countDocuments({
    'entityRef.moduleId': 'platform',
    'entityRef.entityType': 'user',
    'entityRef.entityId': userId,
    action: 'loginFailed',
  });

const plaintextOnlyCount = () =>
  UserModel.collection.countDocuments({
    'security.totp.secret': { $type: 'string', $ne: '' },
    $or: [{ 'security.totp.secretRef': null }, { 'security.totp.secretRef': { $exists: false } }],
  });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    platformPermissions.map((p) => p.key),
  );
  const admin = await makeAccount();
  await rbacService.ensureAssignment(admin.id, String(superAdmin._id), 'organization');
  settingsCtx = {
    userId: admin.id,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  } as unknown as AuthContext;
  await settingsService.set(settingsCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  await settingsService.set(settingsCtx, {
    key: SettingKeys.OfflineEnabled,
    scope: 'organization',
    value: true,
  });
  adminToken = (await passwordStep(admin.email)).accessToken ?? '';
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('an enrolment over HTTP', () => {
  it('keeps the pending secret sealed in the cache, then stores it sealed beside its plaintext', async () => {
    const account = await makeAccount();
    const token = (await passwordStep(account.email)).accessToken ?? '';

    const enrol = await request(app).post('/api/v1/auth/totp/enroll').set(bearer(token)).send({});
    expect(enrol.status).toBe(200);
    const { secret, otpauthUrl } = enrol.body.data as { secret: string; otpauthUrl: string };
    drawn.push(secret);
    expect(otpauthUrl).toContain(secret);

    // Before the first code: sealed under the pending context, the secret nowhere in the value.
    const pending = await getCache().get(`totp:pending:${account.id}`);
    expect(pending?.startsWith('{')).toBe(true);
    expect(pending).not.toContain(secret);
    expect(
      await getSecretStore().open(
        JSON.parse(pending ?? '{}') as SecretRef,
        pendingTotpContext(account.id),
      ),
    ).toBe(secret);

    const verify = await request(app)
      .post('/api/v1/auth/totp/verify')
      .set(bearer(token))
      .send({ code: await freshCode(secret) });
    expect(verify.status).toBe(200);
    expect(await getCache().get(`totp:pending:${account.id}`)).toBeNull();

    const { totp } = (await raw(account.id)).security;
    expect(totp.enabled).toBe(true);
    // Both copies, for one release: the plaintext, and the ref that opens to it.
    expect(totp.secret).toBe(secret);
    expect(totp.secretRef).toMatchObject({
      provider: 'platformCrypto',
      keyId: env.PLATFORM_ENCRYPTION_ACTIVE_KEY,
    });
    expect(JSON.stringify(totp.secretRef)).not.toContain(secret);
    expect(
      await getSecretStore().open(totp.secretRef as SecretRef, totpSecretContext(account.id)),
    ).toBe(secret);

    await signInWithCode(account, secret);
  });

  it('clears both copies when the person turns TOTP off, and when an administrator resets or requires it', async () => {
    const off = await makeAccount();
    const secret = draw();
    await userService.setTotp(off.id, { enabled: true, secret, backupCodeHashes: [] });
    const token = await signInWithCode(off, secret);
    const disable = await request(app)
      .post('/api/v1/auth/totp/disable')
      .set(bearer(token))
      .send({ code: await freshCode(secret) });
    expect(disable.status).toBe(204);
    expect((await raw(off.id)).security.totp).toMatchObject({
      enabled: false,
      secret: null,
      secretRef: null,
    });

    for (const clear of [
      (id: string) => userService.resetTotp(id),
      (id: string) => userService.setTotpRequired(id, true),
    ]) {
      const account = await makeAccount();
      await userService.setTotp(account.id, {
        enabled: true,
        secret: draw(),
        backupCodeHashes: [],
      });
      expect((await raw(account.id)).security.totp.secretRef).not.toBeNull();
      await clear(account.id);
      expect((await raw(account.id)).security.totp).toMatchObject({
        enabled: false,
        secret: null,
        secretRef: null,
      });
    }
  });
});

describe('the boot’s sealing of the plaintext-only accounts', () => {
  it('signs a plaintext-only account in before and after it is sealed, a deleted one sealed too, and is idempotent', async () => {
    const live = await makeAccount();
    const deleted = await makeAccount();
    const liveSecret = draw();
    const deletedSecret = draw();
    await writeLegacyEnrolment(live.id, liveSecret);
    await writeLegacyEnrolment(deleted.id, deletedSecret, { isDeleted: true });
    expect('secretRef' in (await raw(live.id)).security.totp).toBe(false);

    // The release before's row signs in as it is: the plaintext is the copy.
    await signInWithCode(live, liveSecret);

    const before = { live: await raw(live.id), deleted: await raw(deleted.id) };
    const waiting = await plaintextOnlyCount();
    expect(waiting).toBeGreaterThanOrEqual(2);
    expect(await sealLegacyTotpSecrets()).toEqual({
      scanned: waiting,
      sealed: waiting,
      raced: 0,
      failed: 0,
    });
    expect(await plaintextOnlyCount()).toBe(0);

    for (const [account, secret, was] of [
      [live, liveSecret, before.live],
      [deleted, deletedSecret, before.deleted],
    ] as const) {
      const { security, updatedAt } = await raw(account.id);
      expect(security.totp.secret).toBe(secret);
      expect(security.totp.secretRef?.provider).toBe('platformCrypto');
      expect(
        await getSecretStore().open(
          security.totp.secretRef as SecretRef,
          totpSecretContext(account.id),
        ),
      ).toBe(secret);
      // `timestamps: false`: sealing is not an edit of the account.
      expect(updatedAt).toEqual(was.updatedAt);
    }

    await signInWithCode(live, liveSecret);
    expect(await sealLegacyTotpSecrets()).toEqual({ scanned: 0, sealed: 0, raced: 0, failed: 0 });
  });

  it('seals each account once when two processes seal at the same time', async () => {
    const accounts = await Promise.all([1, 2, 3, 4, 5].map(() => makeAccount()));
    const secrets = new Map(accounts.map((account) => [account.id, draw()]));
    for (const account of accounts) {
      await writeLegacyEnrolment(account.id, secrets.get(account.id) ?? '');
    }

    const [first, second] = await Promise.all([sealLegacyTotpSecrets(), sealLegacyTotpSecrets()]);
    // Five rows, five seals between them: whichever read a row the other had sealed lost the
    // compare-and-set (raced) or did not see it at all.
    expect(first.sealed + second.sealed).toBe(5);
    expect(first.failed + second.failed).toBe(0);
    for (const account of accounts) {
      const { totp } = (await raw(account.id)).security;
      expect(
        await getSecretStore().open(totp.secretRef as SecretRef, totpSecretContext(account.id)),
      ).toBe(secrets.get(account.id));
    }
  });
});

describe('an account with the sealed secret alone (what step 2 leaves)', () => {
  it('signs in with a six-digit code and passes both step-ups: adding a passkey and an offline PIN', async () => {
    const account = await makeAccount();
    const secret = draw();
    await userService.setTotp(account.id, { enabled: true, secret, backupCodeHashes: [] });
    await dropPlaintext(account.id);
    expect('secret' in (await raw(account.id)).security.totp).toBe(false);

    const token = await signInWithCode(account, secret);

    const options = await request(app)
      .post('/api/v1/auth/passkeys/registration/options')
      .set(bearer(token))
      .send({ password: PASSWORD, totpCode: await freshCode(secret) });
    expect(options.status).toBe(200);
    const created = await request(app)
      .post('/api/v1/auth/passkeys/registration/verify')
      .set(bearer(token))
      .send({
        response: new SoftAuthenticator().register(
          options.body.data as PasskeyCreationOptionsDto,
          origin,
        ),
      });
    expect(created.status).toBe(201);

    const pin = await request(app)
      .post('/api/v1/auth/offline/grants')
      .set(bearer(token))
      .send({
        deviceLabel: 'هاتف أندرويد',
        unlockMethod: 'pin',
        password: PASSWORD,
        totpCode: await freshCode(secret),
      });
    expect(pin.status).toBe(201);
    expect((pin.body.data as IssuedOfflineGrantDto).grantId).toEqual(expect.any(String));
  });

  it('answers a six-digit code INTERNAL when the ref will not open, writes no loginFailed row, and still takes a backup code', async () => {
    const account = await makeAccount();
    const other = await makeAccount();
    const secret = draw();
    const backupCode = randomBackupCode();
    await userService.setTotp(account.id, {
      enabled: true,
      secret,
      backupCodeHashes: [sha256(backupCode)],
    });
    await userService.setTotp(other.id, { enabled: true, secret: draw(), backupCodeHashes: [] });
    // The other account's ref copied onto this one, the plaintext gone: nothing that opens here.
    await UserModel.collection.updateOne(
      { _id: new Types.ObjectId(account.id) },
      {
        $set: { 'security.totp.secretRef': (await raw(other.id)).security.totp.secretRef },
        $unset: { 'security.totp.secret': '' },
      },
    );

    const step = await passwordStep(account.email);
    const code = await challenge(step.challengeToken ?? '', await freshCode(secret));
    expect(code.status).toBe(500);
    expect(code.body.error.code).toBe(ErrorCodes.INTERNAL);
    expect(JSON.stringify(code.body)).not.toContain(secret);

    const backup = await challenge(step.challengeToken ?? '', backupCode);
    expect(backup.status).toBe(200);
    expect(await loginFailedRows(account.id)).toBe(0);
  });

  it('treats an enabled account with no secret in either form as an error, never as an account without TOTP', async () => {
    const account = await makeAccount();
    const backupCode = randomBackupCode();
    await UserModel.collection.updateOne(
      { _id: new Types.ObjectId(account.id) },
      {
        $set: {
          'security.totp': {
            enabled: true,
            secret: null,
            secretRef: null,
            backupCodeHashes: [sha256(backupCode)],
            required: false,
          },
        },
      },
    );
    await getCache().del(userSnapshotKey(account.id));

    // The sign-in: a six-digit code is a server error, and a backup code still signs in.
    const step = await passwordStep(account.email);
    expect(step.totpRequired).toBe(true);
    const code = await challenge(step.challengeToken ?? '', '123456');
    expect(code.status).toBe(500);
    expect(code.body.error.code).toBe(ErrorCodes.INTERNAL);
    const backup = await challenge(step.challengeToken ?? '', backupCode);
    expect(backup.status).toBe(200);
    const token = (backup.body.data as { accessToken: string }).accessToken;

    // The step-up: never passed on the password alone.
    const withCode = await request(app)
      .post('/api/v1/auth/passkeys/registration/options')
      .set(bearer(token))
      .send({ password: PASSWORD, totpCode: '123456' });
    expect(withCode.status).toBe(500);
    expect(withCode.body.error.code).toBe(ErrorCodes.INTERNAL);
    const withoutCode = await request(app)
      .post('/api/v1/auth/passkeys/registration/options')
      .set(bearer(token))
      .send({ password: PASSWORD });
    expect(withoutCode.status).toBe(401);
    expect(withoutCode.body.error.code).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    // One row, the missing code's: the two server errors wrote none.
    await vi.waitFor(async () => expect(await loginFailedRows(account.id)).toBe(1));
  });
});

describe('the nightly re-wrap (DEC-33)', () => {
  it('is declared among the platform’s scheduled tasks, at 02:55', async () => {
    const res = await request(app).get('/api/v1/platform/scheduled-tasks').set(bearer(adminToken));
    expect(res.status).toBe(200);
    const task = (res.body.data as ScheduledTaskDto[]).find(
      (row) => row.key === 'platform.users.rotateTotpSecretKeys',
    );
    expect(task).toMatchObject({ cron: '55 2 * * *' });
  });

  it('moves every sealed secret onto the new key, deleted accounts included, and they still sign in', async () => {
    const live = await makeAccount();
    const deleted = await makeAccount();
    const secret = draw();
    await userService.setTotp(live.id, { enabled: true, secret, backupCodeHashes: [] });
    await dropPlaintext(live.id);
    await userService.setTotp(deleted.id, { enabled: true, secret: draw(), backupCodeHashes: [] });
    await UserModel.collection.updateOne(
      { _id: new Types.ObjectId(deleted.id) },
      { $set: { isDeleted: true } },
    );

    const settings = env as unknown as {
      PLATFORM_ENCRYPTION_KEYS: string;
      PLATFORM_ENCRYPTION_ACTIVE_KEY: string;
    };
    const keys = settings.PLATFORM_ENCRYPTION_KEYS;
    const active = settings.PLATFORM_ENCRYPTION_ACTIVE_KEY;
    try {
      settings.PLATFORM_ENCRYPTION_KEYS = `${keys},rot2:${Buffer.alloc(32, 11).toString('base64')}`;
      settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = 'rot2';
      cryptoService.resetKeyRing();

      const stale = await UserModel.collection.countDocuments({
        'security.totp.secretRef': { $type: 'object' },
        'security.totp.secretRef.keyId': { $ne: 'rot2' },
      });
      expect(stale).toBeGreaterThanOrEqual(2);

      // The compare-and-set compares the wrapped data key: a write naming another one changes
      // nothing (the filter path is not stripped as unknown).
      const before = (await raw(live.id)).security.totp.secretRef as SecretRef;
      const missed = await UserModel.updateOne(
        {
          _id: live.id,
          'security.totp.secretRef.keyId': before.keyId,
          'security.totp.secretRef.ref.wrappedKey': 'not-the-wrapped-key',
        },
        { $set: { 'security.totp.secretRef': null } },
        { timestamps: false },
      ).exec();
      expect(missed.matchedCount).toBe(0);

      expect(await rotateTotpSecretKeys()).toEqual({ rotated: stale, failed: 0 });
      for (const id of [live.id, deleted.id]) {
        expect((await raw(id)).security.totp.secretRef?.keyId).toBe('rot2');
      }
      await signInWithCode(live, secret);
      expect(await rotateTotpSecretKeys()).toEqual({ rotated: 0, failed: 0 });
    } finally {
      settings.PLATFORM_ENCRYPTION_KEYS = keys;
      settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
      cryptoService.resetKeyRing();
    }
  });
});

describe('the audit trail', () => {
  it('carries none of the secrets drawn above', async () => {
    expect(drawn.length).toBeGreaterThan(10);
    const trail = JSON.stringify(await AuditLogModel.find({}).lean().exec());
    expect(trail).toContain('totpEnrolled');
    for (const secret of drawn) expect(trail).not.toContain(secret);
  });
});
