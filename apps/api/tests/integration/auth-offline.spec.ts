// Offline grants over HTTP (ADR-043, offline-mode design §3.8, §3.11): the five routes, their
// limits, and every row of §3.8's revocation table, end to end through Express, the Redis-shaped
// cache and MongoDB.
//
// The answer table itself (every row of `status()`, in its order, by an injected clock) is unit
// tested in `offline-grant.service.spec.ts`. What this suite proves is the wiring: that each
// decision about a phone or an account revokes the grants it should, with the reason its caller
// passes, where that decision is made — and that the closes which are NOT such a decision (the
// inactivity rule, the stolen-cookie check, a plain logout) leave the grant alone, as the owner
// approved (§8 Q1). And, from S3b, the PIN grant's step-up (§3.3, §3.11): the current password, and
// the TOTP code where the account has one, checked and counted as passkey registration checks them.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { authenticator } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { type Express } from 'express';
import {
  type AuditAction,
  ErrorCodes,
  OFFLINE_MAX_HOURS,
  SettingKeys,
  platformPermissions,
  type IssuedOfflineGrantDto,
  type MeDto,
  type OfflineGrantDto,
  type OfflineGrantStatusDto,
  type PasskeyCreationOptionsDto,
  type PasskeyDto,
  type SessionDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import { userSnapshotKey } from '../../src/platform/auth';
import { relyingParty } from '../../src/platform/auth/passkey.service';
import { SessionModel } from '../../src/platform/auth/session.model';
import { PasskeyModel } from '../../src/platform/auth/passkey.model';
import { passkeyStore } from '../../src/platform/auth/passkey.store';
import {
  OfflineGrantModel,
  type OfflineGrantDoc,
} from '../../src/platform/auth/offline-grant.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { env } from '../../src/infrastructure/config/env';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { SoftAuthenticator } from './helpers/soft-authenticator';

const PASSWORD = 'Str0ng#Pass!';
const NEW_PASSWORD = 'An0ther#Pass!';
const HOUR = 3_600_000;
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let settingsCtx: AuthContext;
const { origin } = relyingParty();

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-offline-test-${Date.now()}`;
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
/**
 * An active account with a password. By default an employee's (§3.2: an employee behind it and no
 * external identity), which is who may use the app offline. A `username` is given only where the
 * test names one (the pilot accounts, OM10); it signs in by its email either way.
 */
const makeAccount = async (
  shape: {
    employee?: boolean;
    external?: { moduleId: string; subjectType: string };
    username?: string;
  } = {},
): Promise<Account> => {
  accountSeq += 1;
  const email = `offline-${accountSeq}@ecms.local`;
  const { user } = await userService.create(
    {
      email,
      ...(shape.username === undefined ? {} : { username: shape.username }),
      firstName: { ar: 'م', en: 'O' },
      lastName: { ar: 'ك', en: 'F' },
      locale: 'ar',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const id = String(user._id);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  await UserModel.updateOne(
    { _id: user._id },
    {
      $set: {
        employeeId: shape.employee === false ? null : new Types.ObjectId(),
        ...(shape.external === undefined
          ? {}
          : { externalSubject: { ...shape.external, subjectId: new Types.ObjectId() } }),
      },
    },
  ).exec();
  await getCache().del(userSnapshotKey(id));
  return { id, email };
};

interface Signed {
  token: string;
  cookie: string;
  sessionId: string;
}

const refreshCookieOf = (res: request.Response): string => {
  const cookie = [res.headers['set-cookie']]
    .flat()
    .find((c): c is string => typeof c === 'string' && c.startsWith('ecms_refresh='));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
};

/** A password sign-in on a device: its access token, refresh cookie and session id. */
const signIn = async (account: Account, password = PASSWORD): Promise<Signed> => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: account.email, password });
  expect(res.status).toBe(200);
  const token = (res.body.data as { accessToken: string }).accessToken;
  const sessions = await request(app).get('/api/v1/auth/sessions').set(bearer(token));
  const current = (sessions.body.data as SessionDto[]).find((s) => s.current);
  expect(current).toBeDefined();
  return { token, cookie: refreshCookieOf(res), sessionId: current?.id ?? '' };
};

/** Add a sign-in passkey from the Security page: step-up, the device's prompt, verify. */
const addPasskey = async (token: string, device: SoftAuthenticator): Promise<PasskeyDto> => {
  const options = await request(app)
    .post('/api/v1/auth/passkeys/registration/options')
    .set(bearer(token))
    .send({ password: PASSWORD });
  expect(options.status).toBe(200);
  const dto = options.body.data as PasskeyCreationOptionsDto;
  // S2 asks for the PRF extension, so the passkey can later release the copy key.
  expect(dto.extensions).toEqual({ prf: {} });
  const created = await request(app)
    .post('/api/v1/auth/passkeys/registration/verify')
    .set(bearer(token))
    .send({ response: device.register(dto, origin) });
  expect(created.status).toBe(201);
  return created.body.data as PasskeyDto;
};

const issueRaw = (token: string, credentialId: string, deviceLabel = 'هاتف العمل') =>
  request(app)
    .post('/api/v1/auth/offline/grants')
    .set(bearer(token))
    .send({ deviceLabel, unlockMethod: 'passkey', boundCredentialId: credentialId });

const issue = async (
  token: string,
  credentialId: string,
  deviceLabel?: string,
): Promise<IssuedOfflineGrantDto> => {
  const res = await issueRaw(token, credentialId, deviceLabel);
  expect(res.status).toBe(201);
  return res.body.data as IssuedOfflineGrantDto;
};

/** A PIN grant's issue, as the phone sends it: the current password (and the TOTP code if any). */
const issuePinRaw = (
  token: string,
  proof: { password?: string; totpCode?: string } = { password: PASSWORD },
  deviceLabel = 'هاتف أندرويد',
) =>
  request(app)
    .post('/api/v1/auth/offline/grants')
    .set(bearer(token))
    .send({ deviceLabel, unlockMethod: 'pin', ...proof });

/**
 * A code that will not expire on its way: the step-up checks the password (argon2) before the code,
 * and a code made in the last seconds of its 30-second step can be refused as the step turns.
 */
const freshCode = async (secret: string): Promise<string> => {
  while (authenticator.timeRemaining() < 5) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return authenticator.generate(secret);
};

/** A six-digit code that is not the current one. */
const wrongCode = (secret: string): string =>
  String((Number(authenticator.generate(secret)) + 1) % 1_000_000).padStart(6, '0');

/** An account with TOTP, signed in through its TOTP step (one guess of its bucket spent). */
const signInWithTotp = async () => {
  const account = await makeAccount();
  const secret = authenticator.generateSecret();
  await userService.setTotp(account.id, { enabled: true, secret, backupCodeHashes: [] });
  await getCache().del(userSnapshotKey(account.id));
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: account.email, password: PASSWORD });
  expect(login.body.data.totpRequired).toBe(true);
  const challengeToken = login.body.data.challengeToken as string;
  const totp = await request(app)
    .post('/api/v1/auth/totp/challenge')
    .send({ challengeToken, code: await freshCode(secret) });
  expect(totp.status).toBe(200);
  return { account, secret, challengeToken, token: totp.body.data.accessToken as string };
};

const failedLoginsOf = async (userId: string): Promise<number> =>
  (await UserModel.findById(userId).lean().exec())?.security.failedLogins ?? -1;

/** The `step` each of these audit rows names. */
const stepsOf = (rows: { changes?: { field: string; new?: unknown }[] }[]): unknown[] =>
  rows.map((row) => row.changes?.find((change) => change.field === 'step')?.new);

const grantsOf = (userId: string) =>
  OfflineGrantModel.find({ userId: new Types.ObjectId(userId) })
    .lean<OfflineGrantDoc[]>()
    .exec();

interface Phone extends Signed {
  account: Account;
  device: SoftAuthenticator;
  passkey: PasskeyDto;
  grant: IssuedOfflineGrantDto;
}

/** A phone set up for offline use: a sign-in, its own passkey, and the grant bound to it. */
const enrolPhone = async (account: Account, label?: string): Promise<Phone> => {
  const signed = await signIn(account);
  const device = new SoftAuthenticator();
  const passkey = await addPasskey(signed.token, device);
  const grant = await issue(signed.token, device.id, label);
  return { ...signed, account, device, passkey, grant };
};

const checkRaw = (body: Record<string, unknown>) =>
  request(app).post('/api/v1/auth/offline/check').send(body);

/** The anonymous check, as the phone sends it. */
const check = async (
  grant: { grantId: string; checkSecret: string },
  wiped = false,
): Promise<OfflineGrantStatusDto> => {
  const res = await checkRaw({
    grantId: grant.grantId,
    checkSecret: grant.checkSecret,
    ...(wiped ? { wiped: true } : {}),
  });
  expect(res.status).toBe(200);
  return res.body.data as OfflineGrantStatusDto;
};

const renewRaw = (token: string, grant: { grantId: string; checkSecret: string }) =>
  request(app)
    .post(`/api/v1/auth/offline/grants/${grant.grantId}/renew`)
    .set(bearer(token))
    .send({ checkSecret: grant.checkSecret });

const renew = async (
  token: string,
  grant: { grantId: string; checkSecret: string },
): Promise<OfflineGrantStatusDto> => {
  const res = await renewRaw(token, grant);
  expect(res.status).toBe(200);
  return res.body.data as OfflineGrantStatusDto;
};

const rowOf = async (grantId: string): Promise<OfflineGrantDoc> => {
  const row = await OfflineGrantModel.findById(grantId).lean<OfflineGrantDoc>().exec();
  if (row === null) throw new Error(`no grant ${grantId}`);
  return row;
};

const reasonOf = async (grantId: string): Promise<string | null> =>
  (await rowOf(grantId)).revokedReason;

/** The grant is untouched on the server, and the phone is told to keep its copy. */
const expectKept = async (grant: IssuedOfflineGrantDto): Promise<void> => {
  expect(await reasonOf(grant.grantId)).toBeNull();
  expect((await check(grant)).action).toBe('keep');
};

/** The grant is revoked with this recorded reason, and the phone is told to wipe. */
const expectRevoked = async (
  grant: IssuedOfflineGrantDto,
  reason: string,
  told: 'closed' | 'accountStopped' = 'closed',
): Promise<void> => {
  const row = await rowOf(grant.grantId);
  expect(row.revokedReason).toBe(reason);
  expect(row.revokedAt).toBeInstanceOf(Date);
  const answer = await check(grant);
  expect(answer).toMatchObject({ action: 'wipe', reason: told, expiresAt: null });
};

const sessionRow = (sessionId: string) =>
  SessionModel.findById(sessionId).lean<{ revokedAt: Date | null; revokedReason: string | null }>();

const refreshRaw = (cookie: string) =>
  request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).send({});

const meOf = (token: string) => request(app).get('/api/v1/auth/me').set(bearer(token));

const setOffline = (value: boolean) =>
  settingsService.set(settingsCtx, {
    key: SettingKeys.OfflineEnabled,
    scope: 'organization',
    value,
  });

/** The pilot accounts (OM10 as built), written as the settings page writes them: over HTTP. */
const setPilotsRaw = (value: unknown) =>
  request(app)
    .patch('/api/v1/platform/settings/values')
    .set(bearer(adminToken))
    .send({ key: SettingKeys.OfflinePilotAccounts, scope: 'organization', value });

const setPilots = async (value: string[]): Promise<void> => {
  const res = await setPilotsRaw(value);
  expect(res.status).toBe(204);
};

const trail = (userId: string, action: AuditAction) =>
  AuditLogModel.find({
    'entityRef.moduleId': 'platform',
    'entityRef.entityType': 'user',
    'entityRef.entityId': userId,
    action,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();

const versionOf = async (userId: string): Promise<number> =>
  (await userService.getById(userId)).__v;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    platformPermissions.map((p) => p.key),
  );
  const admin = await makeAccount({ employee: false });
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
  adminToken = (await signIn(admin)).token;
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
  // The switch ships off (OM10); every test here runs with it on unless it says otherwise.
  await setOffline(true);
});

// ── The routes ──────────────────────────────────────────────────────────────

describe('turning offline use on, and the routes around a grant', () => {
  it('builds every offline_grants index before the first grant is written', async () => {
    // Tests boot with `autoIndex` on; production does not, and its index sync only reports. Drop
    // what Mongoose built, so only `offlineGrantIndexesReady` (run by the first issue of this
    // process) can bring them back — the TTL and the `sessionId` index included.
    await OfflineGrantModel.init();
    await OfflineGrantModel.collection.dropIndexes();
    expect((await OfflineGrantModel.collection.indexes()).map((i) => i.name)).toEqual(['_id_']);

    await enrolPhone(await makeAccount());
    const names = (await OfflineGrantModel.collection.indexes()).map((i) => i.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'ix_userId_revokedAt',
        'ix_sessionId',
        'ix_boundCredentialId',
        'ttl_purgeAt',
      ]),
    );
  });

  it('issues a fingerprint grant from a live session: the secret once, the 72 hours by the server', async () => {
    const account = await makeAccount();
    const signed = await signIn(account);
    const me = (await meOf(signed.token)).body.data as MeDto;
    expect(me.offlineEnabled).toBe(true);

    const device = new SoftAuthenticator();
    const passkey = await addPasskey(signed.token, device);
    const before = Date.now();
    const grant = await issue(signed.token, device.id, '  هاتف العمل  ');
    expect(grant.checkSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const expires = Date.parse(grant.expiresAt) - Date.parse(grant.serverTime);
    expect(expires).toBe(OFFLINE_MAX_HOURS * HOUR);
    expect(Date.parse(grant.serverTime)).toBeGreaterThanOrEqual(before - 1000);

    // Stored: the hash of the secret, never the secret; the bound credential is the WebAuthn id.
    const row = await rowOf(grant.grantId);
    expect(row).toMatchObject({
      userId: new Types.ObjectId(account.id),
      sessionId: new Types.ObjectId(signed.sessionId),
      deviceLabel: 'هاتف العمل',
      unlockMethod: 'passkey',
      boundCredentialId: device.id,
      revokedAt: null,
    });
    expect(JSON.stringify(row)).not.toContain(grant.checkSecret);
    expect(row.boundCredentialId).not.toBe(passkey.id);

    // The person's own list: this phone, marked current; the secret is not in it.
    const listed = await request(app).get('/api/v1/auth/offline/grants').set(bearer(signed.token));
    expect(listed.status).toBe(200);
    const rows = listed.body.data as OfflineGrantDto[];
    expect(rows.map((g) => [g.id, g.current, g.deviceLabel])).toEqual([
      [grant.grantId, true, 'هاتف العمل'],
    ]);
    expect(JSON.stringify(listed.body)).not.toContain(grant.checkSecret);

    // The anonymous check answers keep and moves nothing.
    const checked = await check(grant);
    expect(checked).toMatchObject({
      action: 'keep',
      reason: null,
      expiresAt: grant.expiresAt,
      expired: false,
      permissionsChanged: false,
    });
    expect((await rowOf(grant.grantId)).lastContactAt).toEqual(row.lastContactAt);

    // Audited at issue; a renewal is not audited (`lastContactAt` is its record).
    await vi.waitFor(async () =>
      expect(await trail(account.id, 'offlineGrantIssued')).toHaveLength(1),
    );
    const renewed = await renew(signed.token, grant);
    expect(renewed.action).toBe('keep');
    expect(Date.parse(renewed.expiresAt ?? '')).toBeGreaterThanOrEqual(Date.parse(grant.expiresAt));
    expect(await trail(account.id, 'offlineGrantIssued')).toHaveLength(1);
    expect(await trail(account.id, 'offlineGrantRevoked')).toHaveLength(0);
  });

  it('refuses what is not eligible, a passkey that is not the caller’s, a PIN without its password, and no session', async () => {
    // No employee behind the account (the system super-admin's shape).
    const noEmployee = await makeAccount({ employee: false });
    const noEmployeeToken = (await signIn(noEmployee)).token;
    expect(((await meOf(noEmployeeToken)).body.data as MeDto).offlineEnabled).toBe(false);
    const refused = await issueRaw(noEmployeeToken, 'AAAA');
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe(ErrorCodes.AUTH_OFFLINE_NOT_ELIGIBLE);

    // An external identity (a gold customer), even with an employee id on the row.
    const external = await makeAccount({
      external: { moduleId: 'gold', subjectType: 'goldCompany' },
    });
    const externalToken = (await signIn(external)).token;
    expect(((await meOf(externalToken)).body.data as MeDto).offlineEnabled).toBe(false);
    expect((await issueRaw(externalToken, 'AAAA')).body.error.code).toBe(
      ErrorCodes.AUTH_OFFLINE_NOT_ELIGIBLE,
    );

    // Another account's passkey, by its credential id.
    const other = await enrolPhone(await makeAccount());
    const account = await makeAccount();
    const signed = await signIn(account);
    const notMine = await issueRaw(signed.token, other.device.id);
    expect(notMine.status).toBe(422);
    expect(notMine.body.error.code).toBe(ErrorCodes.AUTH_OFFLINE_CREDENTIAL_UNKNOWN);

    // A PIN unlock carries the password for its step-up (S3b, below); a passkey unlock must name its
    // passkey.
    const pin = await request(app)
      .post('/api/v1/auth/offline/grants')
      .set(bearer(signed.token))
      .send({ deviceLabel: 'هاتف', unlockMethod: 'pin' });
    expect(pin.status).toBe(400);
    const unnamed = await request(app)
      .post('/api/v1/auth/offline/grants')
      .set(bearer(signed.token))
      .send({ deviceLabel: 'هاتف', unlockMethod: 'passkey' });
    expect(unnamed.status).toBe(400);
    // Strict: no field the contract does not name.
    const extra = await request(app)
      .post('/api/v1/auth/offline/grants')
      .set(bearer(signed.token))
      .send({
        deviceLabel: 'هاتف',
        unlockMethod: 'passkey',
        boundCredentialId: 'AAAA',
        userId: account.id,
      });
    expect(extra.status).toBe(400);

    // Issue, renew, list and revoke need a session; the check does not.
    expect((await request(app).post('/api/v1/auth/offline/grants').send({})).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/offline/grants')).status).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/auth/offline/grants/${other.grant.grantId}/renew`)
          .send({ checkSecret: other.grant.checkSecret })
      ).status,
    ).toBe(401);
    expect(
      (await request(app).delete(`/api/v1/auth/offline/grants/${other.grant.grantId}`)).status,
    ).toBe(401);
    expect((await check(other.grant)).action).toBe('keep');
    expect(await OfflineGrantModel.countDocuments({ userId: new Types.ObjectId(account.id) })).toBe(
      0,
    );
  });

  it('answers another account’s grant exactly as it answers a missing one', async () => {
    const owner = await enrolPhone(await makeAccount());
    const intruder = await signIn(await makeAccount());
    const missing = String(new Types.ObjectId());

    const theirs = await request(app)
      .delete(`/api/v1/auth/offline/grants/${owner.grant.grantId}`)
      .set(bearer(intruder.token));
    const none = await request(app)
      .delete(`/api/v1/auth/offline/grants/${missing}`)
      .set(bearer(intruder.token));
    expect(theirs.status).toBe(404);
    expect(none.status).toBe(404);
    expect(theirs.body.error.code).toBe(none.body.error.code);
    expect(theirs.body.error.message).toBe(none.body.error.message);

    // Renewing it — even with its own secret — answers as an unknown grant, and extends nothing.
    const before = await rowOf(owner.grant.grantId);
    const renewTheirs = await renew(intruder.token, owner.grant);
    const renewNone = await renew(intruder.token, {
      grantId: missing,
      checkSecret: owner.grant.checkSecret,
    });
    // Everything but the server's time is the same.
    const withoutTime = (answer: OfflineGrantStatusDto) => ({ ...answer, serverTime: '' });
    expect(withoutTime(renewTheirs)).toEqual(withoutTime(renewNone));
    expect(withoutTime(renewTheirs)).toEqual({
      serverTime: '',
      action: 'wipe',
      reason: 'closed',
      expiresAt: null,
      expired: false,
      permissionsChanged: false,
    });

    // Their list does not show it; the owner's grant is untouched.
    const listed = await request(app)
      .get('/api/v1/auth/offline/grants')
      .set(bearer(intruder.token));
    expect(listed.body.data).toEqual([]);
    const after = await rowOf(owner.grant.grantId);
    expect(after.revokedAt).toBeNull();
    expect(after.lastContactAt).toEqual(before.lastContactAt);
    expect(after.sessionId).toEqual(before.sessionId);
  });

  it('answers a wrong secret and an unknown grant id the same way as a revoked grant', async () => {
    const phone = await enrolPhone(await makeAccount());
    const wrongSecret = await check({ grantId: phone.grant.grantId, checkSecret: 'A'.repeat(43) });
    const unknown = await check({
      grantId: String(new Types.ObjectId()),
      checkSecret: phone.grant.checkSecret,
    });
    for (const answer of [wrongSecret, unknown]) {
      expect(answer).toMatchObject({
        action: 'wipe',
        reason: 'closed',
        expiresAt: null,
        expired: false,
        permissionsChanged: false,
      });
    }
    // A wrong secret revokes nothing, and a malformed one is refused before the service.
    await expectKept(phone.grant);
    expect((await checkRaw({ grantId: phone.grant.grantId, checkSecret: 'short' })).status).toBe(
      400,
    );
    expect(
      (
        await checkRaw({
          grantId: phone.grant.grantId,
          checkSecret: phone.grant.checkSecret,
          wiped: false,
        })
      ).status,
    ).toBe(400);
  });

  it('answers changed permissions at the next contact, and the renew reports them once', async () => {
    const phone = await enrolPhone(await makeAccount());
    await rbacService.invalidateUser(phone.account.id);
    expect(await check(phone.grant)).toMatchObject({ action: 'keep', permissionsChanged: true });
    // The check moves nothing, so it says so again.
    expect((await check(phone.grant)).permissionsChanged).toBe(true);
    expect((await renew(phone.token, phone.grant)).permissionsChanged).toBe(true);
    expect((await renew(phone.token, phone.grant)).permissionsChanged).toBe(false);
    expect((await check(phone.grant)).permissionsChanged).toBe(false);
    await expectKept(phone.grant);
  });

  it('answers an expired grant keep-and-expired by the server’s clock; a renew restarts the 72 hours', async () => {
    const phone = await enrolPhone(await makeAccount());
    const past = new Date(Date.now() - HOUR);
    await OfflineGrantModel.updateOne(
      { _id: new Types.ObjectId(phone.grant.grantId) },
      {
        $set: {
          lastContactAt: new Date(past.getTime() - OFFLINE_MAX_HOURS * HOUR),
          expiresAt: past,
        },
      },
    ).exec();
    expect(await check(phone.grant)).toMatchObject({ action: 'keep', expired: true });
    // Not listed while expired: the list is of active grants.
    const listed = await request(app).get('/api/v1/auth/offline/grants').set(bearer(phone.token));
    expect(listed.body.data).toEqual([]);

    const renewed = await renew(phone.token, phone.grant);
    expect(renewed).toMatchObject({ action: 'keep', expired: true });
    expect(Date.parse(renewed.expiresAt ?? '') - Date.parse(renewed.serverTime)).toBe(
      OFFLINE_MAX_HOURS * HOUR,
    );
    expect(await check(phone.grant)).toMatchObject({ action: 'keep', expired: false });
  });

  it('a renew needs the grant’s own secret', async () => {
    const phone = await enrolPhone(await makeAccount());
    const before = await rowOf(phone.grant.grantId);
    const wrong = await renew(phone.token, {
      grantId: phone.grant.grantId,
      checkSecret: 'B'.repeat(43),
    });
    expect(wrong).toMatchObject({ action: 'wipe', reason: 'closed' });
    const after = await rowOf(phone.grant.grantId);
    expect(after.expiresAt).toEqual(before.expiresAt);
    expect(after.revokedAt).toBeNull();
  });

  it('works for the check after the session row is gone', async () => {
    const phone = await enrolPhone(await makeAccount());
    await SessionModel.deleteOne({ _id: new Types.ObjectId(phone.sessionId) }).exec();
    expect((await check(phone.grant)).action).toBe('keep');
    await expectKept(phone.grant);
  });
});

// ── The PIN grant and its step-up (S3b, §3.3, §3.11) ────────────────────────

describe('a PIN grant, issued on the step-up', () => {
  it('issues on the current password: 201, bound to no passkey, and no password kept anywhere', async () => {
    const account = await makeAccount();
    const signed = await signIn(account);
    const res = await issuePinRaw(signed.token);
    expect(res.status).toBe(201);
    const grant = res.body.data as IssuedOfflineGrantDto;
    expect(grant.checkSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(grant.expiresAt) - Date.parse(grant.serverTime)).toBe(
      OFFLINE_MAX_HOURS * HOUR,
    );

    // The account has no passkey: a PIN grant needs none, and binds none.
    expect(await PasskeyModel.countDocuments({ userId: new Types.ObjectId(account.id) })).toBe(0);
    const row = await rowOf(grant.grantId);
    expect(row).toMatchObject({
      userId: new Types.ObjectId(account.id),
      sessionId: new Types.ObjectId(signed.sessionId),
      deviceLabel: 'هاتف أندرويد',
      unlockMethod: 'pin',
      boundCredentialId: null,
      revokedAt: null,
    });
    const listed = await request(app).get('/api/v1/auth/offline/grants').set(bearer(signed.token));
    expect(
      (listed.body.data as OfflineGrantDto[]).map((g) => [g.id, g.unlockMethod, g.current]),
    ).toEqual([[grant.grantId, 'pin', true]]);
    expect(await check(grant)).toMatchObject({ action: 'keep', reason: null });

    // Audited with its method; the password is in neither the grant nor any audit row.
    await vi.waitFor(async () =>
      expect(await trail(account.id, 'offlineGrantIssued')).toHaveLength(1),
    );
    const [issued] = await trail(account.id, 'offlineGrantIssued');
    expect(issued?.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'unlockMethod', new: 'pin' })]),
    );
    expect(JSON.stringify(row)).not.toContain(PASSWORD);
    const everything = await AuditLogModel.find({ 'entityRef.entityId': account.id }).lean().exec();
    expect(JSON.stringify(everything)).not.toContain(PASSWORD);
    // A right password counts nothing, and writes no failed sign-in.
    expect(await failedLoginsOf(account.id)).toBe(0);
    expect(await trail(account.id, 'loginFailed')).toHaveLength(0);
  });

  it('issues with passkeys switched off: the PIN is the path then (ADR-036)', async () => {
    const organization = { userId: null, branchId: null };
    const before = await settingsService.resolve<boolean>(
      SettingKeys.PasskeysEnabled,
      organization,
    );
    await settingsService.set(settingsCtx, {
      key: SettingKeys.PasskeysEnabled,
      scope: 'organization',
      value: false,
    });
    try {
      const signed = await signIn(await makeAccount());
      // The passkey switch is off: adding a passkey is refused before its step-up…
      const registration = await request(app)
        .post('/api/v1/auth/passkeys/registration/options')
        .set(bearer(signed.token))
        .send({ password: PASSWORD });
      expect(registration.status).toBe(403);
      expect(registration.body.error.code).toBe(ErrorCodes.AUTH_PASSKEYS_DISABLED);
      // …and the PIN's step-up, which reads no switch, still runs.
      const res = await issuePinRaw(signed.token);
      expect(res.status).toBe(201);
      expect((await rowOf((res.body.data as IssuedOfflineGrantDto).grantId)).unlockMethod).toBe(
        'pin',
      );
    } finally {
      await settingsService.set(settingsCtx, {
        key: SettingKeys.PasskeysEnabled,
        scope: 'organization',
        value: before,
      });
    }
  });

  it('refuses a wrong password (401), writes no grant, and counts it toward the lockout as offline-pin-step-up', async () => {
    const account = await makeAccount();
    const signed = await signIn(account);
    const wrong = 'Wr0ng#Guess!';
    const res = await issuePinRaw(signed.token, { password: wrong });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe(ErrorCodes.AUTH_INVALID_CREDENTIALS);
    expect(await grantsOf(account.id)).toEqual([]);
    expect(await failedLoginsOf(account.id)).toBe(1);
    await vi.waitFor(async () =>
      expect(stepsOf(await trail(account.id, 'loginFailed'))).toEqual(['offline-pin-step-up']),
    );
    const everything = await AuditLogModel.find({ 'entityRef.entityId': account.id }).lean().exec();
    expect(JSON.stringify(everything)).not.toContain(wrong);
  });

  it('locks the account at the threshold, as the sign-in page would; then even the right password is refused', async () => {
    const maxAttempts = await settingsService.resolve<number>(SettingKeys.LockoutMaxAttempts, {
      userId: null,
      branchId: null,
    });
    const account = await makeAccount();
    const signed = await signIn(account);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const res = await issuePinRaw(signed.token, { password: `Wr0ng#${String(attempt)}` });
      expect(res.body.error.code).toBe(ErrorCodes.AUTH_INVALID_CREDENTIALS);
    }
    await vi.waitFor(async () => {
      expect(stepsOf(await trail(account.id, 'loginFailed'))).toHaveLength(maxAttempts - 1);
      expect(stepsOf(await trail(account.id, 'lockout'))).toEqual(['offline-pin-step-up']);
    });
    expect(new Set(stepsOf(await trail(account.id, 'loginFailed')))).toEqual(
      new Set(['offline-pin-step-up']),
    );

    const locked = await issuePinRaw(signed.token);
    expect(locked.status).toBe(401);
    expect(locked.body.error.code).toBe(ErrorCodes.AUTH_ACCOUNT_LOCKED);
    expect(await grantsOf(account.id)).toEqual([]);
    // One lockout: the sign-in page is locked too.
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: account.email, password: PASSWORD });
    expect(login.status).toBe(401);
    expect(login.body.error.code).toBe(ErrorCodes.AUTH_ACCOUNT_LOCKED);
  });

  it('asks a TOTP account for its code: missing or wrong refused with a row, the right one issued', async () => {
    const { account, secret, token } = await signInWithTotp();
    const missing = await issuePinRaw(token, { password: PASSWORD });
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    const wrong = await issuePinRaw(token, { password: PASSWORD, totpCode: wrongCode(secret) });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    // The password is checked first: a wrong one is refused as such, whatever the code.
    const badPassword = await issuePinRaw(token, {
      password: 'Wr0ng#Guess!',
      totpCode: await freshCode(secret),
    });
    expect(badPassword.body.error.code).toBe(ErrorCodes.AUTH_INVALID_CREDENTIALS);
    expect(await grantsOf(account.id)).toEqual([]);
    await vi.waitFor(async () =>
      expect(stepsOf(await trail(account.id, 'loginFailed'))).toEqual([
        'offline-pin-step-up-totp',
        'offline-pin-step-up-totp',
        'offline-pin-step-up',
      ]),
    );

    const res = await issuePinRaw(token, { password: PASSWORD, totpCode: await freshCode(secret) });
    expect(res.status).toBe(201);
    expect((await rowOf((res.body.data as IssuedOfflineGrantDto).grantId)).unlockMethod).toBe(
      'pin',
    );
  });

  it('answers the eleventh code guess 429, in the bucket the sign-in’s TOTP step uses', async () => {
    const { account, secret, challengeToken, token } = await signInWithTotp();
    // The sign-in's own TOTP step spent one guess; four more wrong ones there…
    for (let i = 0; i < 4; i += 1) {
      const guess = await request(app)
        .post('/api/v1/auth/totp/challenge')
        .send({ challengeToken, code: wrongCode(secret) });
      expect(guess.body.error.code).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    }
    // …and five at the PIN's step-up make ten.
    for (let i = 0; i < 5; i += 1) {
      const guess = await issuePinRaw(token, { password: PASSWORD, totpCode: wrongCode(secret) });
      expect(guess.body.error.code).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    }
    // The eleventh is refused even with the right code: six issues, under the route's own ten.
    const eleventh = await issuePinRaw(token, {
      password: PASSWORD,
      totpCode: await freshCode(secret),
    });
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(await grantsOf(account.id)).toEqual([]);
    // One bucket: the sign-in's TOTP step is now refused too.
    const signInStep = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({ challengeToken, code: await freshCode(secret) });
    expect(signInStep.status).toBe(429);
  });

  it('refuses a malformed PIN issue (400) before any password is checked or counted', async () => {
    const account = await makeAccount();
    const signed = await signIn(account);
    const send = (body: Record<string, unknown>) =>
      request(app).post('/api/v1/auth/offline/grants').set(bearer(signed.token)).send(body);
    const bodies: Record<string, unknown>[] = [
      // No password.
      { deviceLabel: 'هاتف', unlockMethod: 'pin' },
      { deviceLabel: 'هاتف', unlockMethod: 'pin', password: '' },
      { deviceLabel: 'هاتف', unlockMethod: 'pin', password: 'x'.repeat(257) },
      // A passkey named on a PIN grant.
      { deviceLabel: 'هاتف', unlockMethod: 'pin', password: PASSWORD, boundCredentialId: 'AAAA' },
      // A code that is not six ASCII digits.
      { deviceLabel: 'هاتف', unlockMethod: 'pin', password: PASSWORD, totpCode: '12345' },
      { deviceLabel: 'هاتف', unlockMethod: 'pin', password: 'Wr0ng#Guess!', totpCode: '١٢٣٤٥٦' },
      // A password or a code on a fingerprint grant.
      { deviceLabel: 'هاتف', unlockMethod: 'passkey', boundCredentialId: 'AAAA', password: 'x' },
      {
        deviceLabel: 'هاتف',
        unlockMethod: 'passkey',
        boundCredentialId: 'AAAA',
        totpCode: '123456',
      },
    ];
    for (const body of bodies) {
      const res = await send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(await failedLoginsOf(account.id)).toBe(0);
    expect(await trail(account.id, 'loginFailed')).toHaveLength(0);
    expect(await grantsOf(account.id)).toEqual([]);
  });

  it('proves the person before the grant’s own checks: a refused grant still counts a wrong password', async () => {
    // The design's order (§3.11): the controller runs the step-up, then the service checks the
    // account, eligibility and the switch.
    await setOffline(false);
    const account = await makeAccount();
    const signed = await signIn(account);
    const wrong = await issuePinRaw(signed.token, { password: 'Wr0ng#Guess!' });
    expect(wrong.body.error.code).toBe(ErrorCodes.AUTH_INVALID_CREDENTIALS);
    expect(await failedLoginsOf(account.id)).toBe(1);
    const off = await issuePinRaw(signed.token);
    expect(off.status).toBe(403);
    expect(off.body.error.code).toBe(ErrorCodes.AUTH_OFFLINE_DISABLED);
    expect(await grantsOf(account.id)).toEqual([]);
  });
});

// ── §3.8's revocation table, row by row ─────────────────────────────────────

describe('what revokes a grant (§3.8), and what keeps it', () => {
  it('sign-out on this phone: a plain logout leaves the grant; the phone’s report revokes it as wiped-on-device', async () => {
    const phone = await enrolPhone(await makeAccount());
    const logout = await request(app).post('/api/v1/auth/logout').set(bearer(phone.token));
    expect(logout.status).toBe(204);
    expect((await sessionRow(phone.sessionId))?.revokedReason).toBe('logout');
    // Logout carries no grant logic: the browser's inactivity countdown signs out the same way.
    await expectKept(phone.grant);

    // The deliberate sign-out's wipe report (step 0).
    const reported = await check(phone.grant, true);
    expect(reported).toMatchObject({ action: 'wipe', reason: 'closed' });
    await expectRevoked(phone.grant, 'wiped-on-device');
    const revocations = await trail(phone.account.id, 'offlineGrantRevoked');
    expect(revocations).toHaveLength(1);
    expect(revocations[0]?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'reason', new: 'wiped-on-device' }),
      ]),
    );
    // Its owner is the actor: only the phone holding the secret can send it.
    expect(String(revocations[0]?.actor?.userId)).toBe(phone.account.id);
  });

  it('another wipe the phone decides itself: the same report, which changes nothing on a grant already revoked', async () => {
    const phone = await enrolPhone(await makeAccount());
    const off = await request(app)
      .delete(`/api/v1/auth/offline/grants/${phone.grant.grantId}`)
      .set(bearer(phone.token));
    expect(off.status).toBe(204);
    expect((await check(phone.grant, true)).action).toBe('wipe');
    // The first revocation's reason stays, and no second row is written.
    await expectRevoked(phone.grant, 'user-revoked');
    expect(await trail(phone.account.id, 'offlineGrantRevoked')).toHaveLength(1);
  });

  it('the person removes another phone’s copy: its grant, and that phone’s live session', async () => {
    const account = await makeAccount();
    const here = await enrolPhone(account, 'هذا الهاتف');
    const there = await enrolPhone(account, 'الهاتف الآخر');

    const listed = await request(app).get('/api/v1/auth/offline/grants').set(bearer(here.token));
    const rows = listed.body.data as OfflineGrantDto[];
    expect(rows.find((g) => g.id === there.grant.grantId)?.current).toBe(false);
    expect(rows.find((g) => g.id === here.grant.grantId)?.current).toBe(true);

    const removed = await request(app)
      .delete(`/api/v1/auth/offline/grants/${there.grant.grantId}`)
      .set(bearer(here.token));
    expect(removed.status).toBe(204);
    await expectRevoked(there.grant, 'user-revoked');
    expect((await sessionRow(there.sessionId))?.revokedReason).toBe('user-revoked');
    expect((await meOf(there.token)).status).toBe(401);
    expect((await refreshRaw(there.cookie)).status).toBe(401);
    // This phone keeps its session and its grant.
    expect((await meOf(here.token)).status).toBe(200);
    await expectKept(here.grant);
  });

  it('removing another phone’s copy leaves a session that already closed as it closed', async () => {
    const account = await makeAccount();
    const here = await enrolPhone(account);
    const there = await enrolPhone(account);
    await request(app).post('/api/v1/auth/logout').set(bearer(there.token)).expect(204);

    const removed = await request(app)
      .delete(`/api/v1/auth/offline/grants/${there.grant.grantId}`)
      .set(bearer(here.token));
    expect(removed.status).toBe(204);
    await expectRevoked(there.grant, 'user-revoked');
    expect((await sessionRow(there.sessionId))?.revokedReason).toBe('logout');

    // And one whose session row is gone altogether (TTL-deleted at its expiry).
    const third = await enrolPhone(account);
    await SessionModel.deleteOne({ _id: new Types.ObjectId(third.sessionId) }).exec();
    const gone = await request(app)
      .delete(`/api/v1/auth/offline/grants/${third.grant.grantId}`)
      .set(bearer(here.token));
    expect(gone.status).toBe(204);
    await expectRevoked(third.grant, 'user-revoked');
    await expectKept(here.grant);
  });

  it('the person closes another phone’s session on the Security page: the grant it linked, in the same call', async () => {
    const account = await makeAccount();
    const here = await enrolPhone(account);
    const there = await enrolPhone(account);
    const closed = await request(app)
      .delete(`/api/v1/auth/sessions/${there.sessionId}`)
      .set(bearer(here.token));
    expect(closed.status).toBe(204);
    await expectRevoked(there.grant, 'user-revoked');
    await expectKept(here.grant);
  });

  it('the person turns offline use off on this phone: the grant only, never the session in use', async () => {
    const phone = await enrolPhone(await makeAccount());
    const off = await request(app)
      .delete(`/api/v1/auth/offline/grants/${phone.grant.grantId}`)
      .set(bearer(phone.token));
    expect(off.status).toBe(204);
    await expectRevoked(phone.grant, 'user-revoked');
    expect((await sessionRow(phone.sessionId))?.revokedAt).toBeNull();
    expect((await meOf(phone.token)).status).toBe(200);
    expect((await refreshRaw(phone.cookie)).status).toBe(200);
    // A revoked grant is never revived, not even by its own phone's renew.
    expect((await renew(phone.token, phone.grant)).action).toBe('wipe');
    expect((await rowOf(phone.grant.grantId)).revokedReason).toBe('user-revoked');
  });

  it('a password changed on another device: every grant but the one linked to the session that changed it', async () => {
    const account = await makeAccount();
    const here = await enrolPhone(account);
    const there = await enrolPhone(account);
    const changed = await request(app)
      .post('/api/v1/auth/password/change')
      .set(bearer(here.token))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(204);
    await expectRevoked(there.grant, 'password-changed');
    expect((await sessionRow(there.sessionId))?.revokedReason).toBe('password-changed');
    await expectKept(here.grant);
    expect((await meOf(here.token)).status).toBe(200);
  });

  it('an administrator’s force sign-out: every grant, including one whose session had already closed', async () => {
    const account = await makeAccount();
    const live = await enrolPhone(account);
    const idle = await enrolPhone(account);
    // This phone's session already closed (a plain logout, as the inactivity countdown makes), so
    // it is no longer in the session list; its grant was kept.
    await request(app).post('/api/v1/auth/logout').set(bearer(idle.token)).expect(204);
    await expectKept(idle.grant);

    const forced = await request(app)
      .delete(`/api/v1/platform/users/${account.id}/sessions`)
      .set(bearer(adminToken));
    expect(forced.status).toBe(204);
    await expectRevoked(live.grant, 'admin-force-logout');
    await expectRevoked(idle.grant, 'admin-force-logout');

    // Also when no session at all was live.
    const lone = await enrolPhone(await makeAccount());
    await request(app).post('/api/v1/auth/logout').set(bearer(lone.token)).expect(204);
    await request(app)
      .delete(`/api/v1/platform/users/${lone.account.id}/sessions`)
      .set(bearer(adminToken))
      .expect(204);
    await expectRevoked(lone.grant, 'admin-force-logout');
    // The administrator is the actor of the recorded revocation.
    const rows = await trail(lone.account.id, 'offlineGrantRevoked');
    expect(rows).toHaveLength(1);
    expect(String(rows[0]?.actor?.userId)).toBe(settingsCtx.userId);
  });

  it('an administrator’s password reset records admin-password-reset whichever hook runs first', async () => {
    const account = await makeAccount();
    const phone = await enrolPhone(account);
    // A grant bound to a passkey reached by the passkey removal (first), and one whose passkey was
    // already gone, reached by the session hook.
    const second = await enrolPhone(account);
    await OfflineGrantModel.updateOne(
      { _id: new Types.ObjectId(second.grant.grantId) },
      { $set: { boundCredentialId: null } },
    ).exec();

    const reset = await request(app)
      .post(`/api/v1/platform/users/${account.id}/reset-password`)
      .set(bearer(adminToken))
      .send({});
    expect(reset.status).toBe(200);
    await expectRevoked(phone.grant, 'admin-password-reset');
    await expectRevoked(second.grant, 'admin-password-reset');
    expect(await trail(account.id, 'offlineGrantRevoked')).toHaveLength(2);
  });

  it('an administrator’s TOTP reset, and TOTP made required, revoke every grant with their reasons', async () => {
    const resetAccount = await makeAccount();
    const resetPhone = await enrolPhone(resetAccount);
    await request(app)
      .post(`/api/v1/platform/users/${resetAccount.id}/totp/reset`)
      .set(bearer(adminToken))
      .expect(204);
    await expectRevoked(resetPhone.grant, 'admin-totp-reset');

    const requiredAccount = await makeAccount();
    const requiredPhone = await enrolPhone(requiredAccount);
    await request(app)
      .post(`/api/v1/platform/users/${requiredAccount.id}/totp/require`)
      .set(bearer(adminToken))
      .send({ required: true })
      .expect(204);
    await expectRevoked(requiredPhone.grant, 'admin-totp-required');
  });

  it('suspending or archiving the account: every grant, and the phone is told the account stopped', async () => {
    for (const status of ['suspended', 'archived'] as const) {
      const account = await makeAccount();
      const phone = await enrolPhone(account);
      const changed = await request(app)
        .post(`/api/v1/platform/users/${account.id}/status`)
        .set(bearer(adminToken))
        .send({ status, version: await versionOf(account.id) });
      expect(changed.status).toBe(200);
      // In-process event handlers: the session hook and the passkey removal record the same reason.
      await vi.waitFor(async () =>
        expect(await reasonOf(phone.grant.grantId)).toBe(`user-${status}`),
      );
      await expectRevoked(phone.grant, `user-${status}`, 'accountStopped');
    }
  });

  it('deleting the account: the grant revoked by the delete’s hooks, the phone told the account stopped', async () => {
    const account = await makeAccount();
    const phone = await enrolPhone(account);
    const deleted = await request(app)
      .delete(`/api/v1/platform/users/${account.id}`)
      .set(bearer(adminToken));
    expect(deleted.status).toBe(204);
    // A delete is an archive too (`softDelete` announces `archived`, then the delete), so whichever
    // of their hooks reaches the grant first records its reason; the first reason stays.
    await vi.waitFor(async () =>
      expect(['user-archived', 'user-deleted']).toContain(await reasonOf(phone.grant.grantId)),
    );
    expect(await check(phone.grant)).toMatchObject({ action: 'wipe', reason: 'accountStopped' });
    // The handler writes the grant, then its audit row: the row may land after the reason does.
    await vi.waitFor(async () =>
      expect(await trail(account.id, 'offlineGrantRevoked')).toHaveLength(1),
    );
  });

  it('a contact finding the account not active revokes the grant as user-not-active', async () => {
    // As for a PIN grant, which no passkey removal reaches, or a hook that did not run.
    const phone = await enrolPhone(await makeAccount());
    await UserModel.updateOne(
      { _id: new Types.ObjectId(phone.account.id) },
      { $set: { status: 'suspended' } },
    ).exec();
    expect(await check(phone.grant)).toMatchObject({ action: 'wipe', reason: 'accountStopped' });
    await expectRevoked(phone.grant, 'user-not-active', 'accountStopped');
  });

  it('the bound passkey removed by the person: the grants it unlocks, and no other', async () => {
    const account = await makeAccount();
    const here = await enrolPhone(account);
    const there = await enrolPhone(account);
    const removed = await request(app)
      .delete(`/api/v1/auth/passkeys/${there.passkey.id}`)
      .set(bearer(here.token));
    expect(removed.status).toBe(204);
    await expectRevoked(there.grant, 'passkey-removed');
    await expectKept(here.grant);
    // The session that phone uses is not a decision of this removal.
    expect((await sessionRow(there.sessionId))?.revokedAt).toBeNull();
  });

  // ADR-035 §8's bulk removals reach the phones through the passkey store's own hook, not only
  // through the session hook that usually runs beside it: alone, for instance, when the session
  // hook fails after the passkeys went, or on a reactivation (`user-active`).
  it('the bulk passkey removal on its own: every passkey-bound grant, with its reason; a PIN grant untouched', async () => {
    const account = await makeAccount();
    const bound = await enrolPhone(account);
    // A real PIN grant (S3b), from another phone's session, which also added a passkey: the PIN
    // grant is bound to none of the account's passkeys, so their removal does not reach it.
    const pinSigned = await signIn(account);
    await addPasskey(pinSigned.token, new SoftAuthenticator());
    const pinIssued = await issuePinRaw(pinSigned.token);
    expect(pinIssued.status).toBe(201);
    const pin = { grant: pinIssued.body.data as IssuedOfflineGrantDto };
    expect(await rowOf(pin.grant.grantId)).toMatchObject({
      unlockMethod: 'pin',
      boundCredentialId: null,
    });

    expect(await passkeyStore.removeAllForUser(account.id, 'user-active')).toBe(2);
    await expectRevoked(bound.grant, 'user-active');
    await expectKept(pin.grant);
    // Not a decision about the sessions.
    expect((await sessionRow(bound.sessionId))?.revokedAt).toBeNull();

    // Also when the passkeys were already gone (two removals racing): the phones are still reached.
    const raced = await enrolPhone(await makeAccount());
    await PasskeyModel.deleteMany({ userId: new Types.ObjectId(raced.account.id) }).exec();
    expect(await passkeyStore.removeAllForUser(raced.account.id, 'user-deleted')).toBe(0);
    await expectRevoked(raced.grant, 'user-deleted');
  });

  it('a fourth active grant replaces the one least recently in contact, not the first enrolled', async () => {
    const account = await makeAccount();
    const phone = await enrolPhone(account, 'الأول');
    // Each grant from a phone of its own (its own session): one session holds one copy, so a
    // second issue from the same session replaces its first (next test).
    const issueOnAnotherPhone = async (label: string) =>
      issue((await signIn(account)).token, phone.device.id, label);
    const second = await issueOnAnotherPhone('الثاني');
    // Kept: only the phone that holds a grant renews it, from its own session (below).
    const thirdPhone = await signIn(account);
    const third = await issue(thirdPhone.token, phone.device.id, 'الثالث');
    const contactedAt = async (grantId: string, hoursAgo: number) =>
      OfflineGrantModel.updateOne(
        { _id: new Types.ObjectId(grantId) },
        { $set: { lastContactAt: new Date(Date.now() - hoursAgo * HOUR) } },
      ).exec();
    // The first enrolled is the one in daily use; the second has not been in contact the longest.
    await contactedAt(phone.grant.grantId, 1);
    await contactedAt(second.grantId, 5);
    await contactedAt(third.grantId, 3);

    const fourth = await issueOnAnotherPhone('الرابع');
    await expectRevoked(second, 'replaced');
    await expectKept(phone.grant);
    await expectKept(third);
    await expectKept(fourth);
    const listed = await request(app).get('/api/v1/auth/offline/grants').set(bearer(phone.token));
    expect((listed.body.data as OfflineGrantDto[]).map((g) => g.deviceLabel).sort()).toEqual(
      ['الأول', 'الثالث', 'الرابع'].sort(),
    );

    // An expired grant does not count; renewing it while three others are active replaces the
    // least recently contacted of them.
    const expired = new Date(Date.now() - HOUR);
    await OfflineGrantModel.updateOne(
      { _id: new Types.ObjectId(third.grantId) },
      {
        $set: {
          expiresAt: expired,
          lastContactAt: new Date(expired.getTime() - OFFLINE_MAX_HOURS * HOUR),
        },
      },
    ).exec();
    const fifth = await issueOnAnotherPhone('الخامس');
    await expectKept(fifth);
    expect(await reasonOf(phone.grant.grantId)).toBeNull();
    await contactedAt(fourth.grantId, 2);
    await contactedAt(phone.grant.grantId, 1);
    expect((await renew(thirdPhone.token, third)).action).toBe('keep');
    await expectRevoked(fourth, 'replaced');
    await expectKept(third);
    await expectKept(phone.grant);
    await expectKept(fifth);
  });

  it('a repeated enrolment from one session replaces that session’s earlier grant, and no other phone', async () => {
    const account = await makeAccount();
    const phoneA = await enrolPhone(account, 'أ');
    const phoneB = await enrolPhone(account, 'ب');
    // Phone C's enrolment: the first answer was lost on a weak network, the retry got through.
    const phoneC = await enrolPhone(account, 'ج');
    const retried = await issue(phoneC.token, phoneC.device.id, 'ج');
    await expectRevoked(phoneC.grant, 'replaced');
    await expectKept(phoneA.grant);
    await expectKept(phoneB.grant);
    await expectKept(retried);

    // Two issues sent together from that session: one grant stays, and still no other phone is
    // replaced, whichever order the server runs them in.
    const both = await Promise.all([
      issue(phoneC.token, phoneC.device.id, 'ج'),
      issue(phoneC.token, phoneC.device.id, 'ج'),
    ]);
    await expectRevoked(retried, 'replaced');
    const kept = [];
    for (const grant of both) if ((await reasonOf(grant.grantId)) === null) kept.push(grant);
    expect(kept).toHaveLength(1);
    await expectKept(phoneA.grant);
    await expectKept(phoneB.grant);
  });

  it('the setting turned off: issue refused, the offer withdrawn, and each grant wiped at its next contact', async () => {
    const phone = await enrolPhone(await makeAccount());
    await setOffline(false);
    try {
      expect(((await meOf(phone.token)).body.data as MeDto).offlineEnabled).toBe(false);
      const refused = await issueRaw(phone.token, phone.device.id);
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe(ErrorCodes.AUTH_OFFLINE_DISABLED);
      // Recorded at the contact, not when the switch moved.
      expect(await reasonOf(phone.grant.grantId)).toBeNull();
      expect(await check(phone.grant)).toMatchObject({ action: 'wipe', reason: 'closed' });
      expect(await reasonOf(phone.grant.grantId)).toBe('offline-disabled');
    } finally {
      await setOffline(true);
    }
    // Turning it back on restores nothing: the phone enrols again.
    await expectRevoked(phone.grant, 'offline-disabled');
    expect((await meOf(phone.token)).status).toBe(200);
  });

  it('eligibility lost (no employee, or an external identity): wiped at the next contact as not-eligible', async () => {
    const noEmployee = await enrolPhone(await makeAccount());
    await UserModel.updateOne(
      { _id: new Types.ObjectId(noEmployee.account.id) },
      { $set: { employeeId: null } },
    ).exec();
    expect(await check(noEmployee.grant)).toMatchObject({ action: 'wipe', reason: 'closed' });
    await expectRevoked(noEmployee.grant, 'not-eligible');

    const external = await enrolPhone(await makeAccount());
    await UserModel.updateOne(
      { _id: new Types.ObjectId(external.account.id) },
      {
        $set: {
          externalSubject: {
            moduleId: 'gold',
            subjectType: 'goldCompany',
            subjectId: new Types.ObjectId(),
          },
        },
      },
    ).exec();
    expect((await renew(external.token, external.grant)).action).toBe('wipe');
    await expectRevoked(external.grant, 'not-eligible');
  });

  // OM10 as built (the owner's decision of 2026-12-02): no staging, so the phone QA runs in
  // production on named test accounts with the switch off, and every other employee sees nothing.
  it('the switch off with pilot accounts: only a listed account is offered and issued, and emptying the list wipes it at its next check', async () => {
    const pilot = await makeAccount({ username: 'offline-pilot-qa' });
    const colleague = await makeAccount({ username: 'offline-colleague' });
    await setOffline(false);
    try {
      // Listed as the owner might type it: the match ignores case.
      await setPilots(['Offline-Pilot-QA']);

      const phone = await enrolPhone(pilot);
      expect(((await meOf(phone.token)).body.data as MeDto).offlineEnabled).toBe(true);
      expect(await check(phone.grant)).toMatchObject({ action: 'keep', reason: null });
      expect((await renew(phone.token, phone.grant)).action).toBe('keep');

      const other = await signIn(colleague);
      expect(((await meOf(other.token)).body.data as MeDto).offlineEnabled).toBe(false);
      const device = new SoftAuthenticator();
      await addPasskey(other.token, device);
      const refused = await issueRaw(other.token, device.id);
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe(ErrorCodes.AUTH_OFFLINE_DISABLED);
      expect(await OfflineGrantModel.countDocuments({ userId: colleague.id }).exec()).toBe(0);

      // Emptied: the server never kept who was listed, so the next contact finds the switch off.
      await setPilots([]);
      expect(await reasonOf(phone.grant.grantId)).toBeNull();
      expect(((await meOf(phone.token)).body.data as MeDto).offlineEnabled).toBe(false);
      expect(await check(phone.grant)).toMatchObject({ action: 'wipe', reason: 'closed' });
      await expectRevoked(phone.grant, 'offline-disabled');

      // Each change is the settings module's own audit row, as for every setting.
      const changes = await AuditLogModel.find({
        'entityRef.moduleId': 'platform',
        'entityRef.entityType': 'setting',
        'entityRef.entityId': SettingKeys.OfflinePilotAccounts,
        action: 'settingChanged',
      })
        .sort({ _id: -1 })
        .limit(2)
        .lean()
        .exec();
      expect(changes.map((row) => row.changes?.[0]?.new)).toEqual([[], ['Offline-Pilot-QA']]);
    } finally {
      await setPilots([]);
      await setOffline(true);
    }
  });

  it('the pilot list is ignored while the switch is on, and refused when it is not a list of usernames', async () => {
    await setPilots(['someone-else']);
    try {
      const phone = await enrolPhone(await makeAccount({ username: 'offline-not-listed' }));
      expect(((await meOf(phone.token)).body.data as MeDto).offlineEnabled).toBe(true);
      expect((await check(phone.grant)).action).toBe('keep');

      // The list names production accounts: `GET /settings/me` sends it only to the settings
      // page's readers (`setting.view`), and leaves it out for every other employee.
      const mySettings = async (token: string) => {
        const res = await request(app).get('/api/v1/platform/settings/me').set(bearer(token));
        expect(res.status).toBe(200);
        const all = res.body.data as { key: string; value: unknown }[];
        return all.filter((s) => s.key === SettingKeys.OfflinePilotAccounts);
      };
      expect(await mySettings(phone.token)).toEqual([]);
      expect((await mySettings(adminToken)).map((s) => s.value)).toEqual([['someone-else']]);
    } finally {
      await setPilots([]);
    }

    const definitions = await request(app)
      .get('/api/v1/platform/settings/definitions')
      .set(bearer(adminToken));
    expect(
      (definitions.body.data as { key: string; type: string }[]).find(
        (d) => d.key === SettingKeys.OfflinePilotAccounts,
      ),
    ).toMatchObject({ type: 'array', defaultValue: [], allowedScopes: ['organization'] });

    const twentyOne = Array.from({ length: 21 }, (_, i) => `pilot-${String(i + 1)}`);
    for (const value of [
      ['not a username'],
      ['ok-name', 'a@b.c'],
      twentyOne,
      ['pilot-one', 'PILOT-ONE'],
      'pilot-one',
    ]) {
      const res = await setPilotsRaw(value);
      expect(res.status, JSON.stringify(value)).toBe(422);
      expect(res.body.error.code).toBe(ErrorCodes.SETTING_INVALID_VALUE);
    }
    // The page shows the message under the field: it names the entry, not only the rule.
    const named = await setPilotsRaw(['pilot.one', 'pilot two', 'pilot.three']);
    expect(named.status).toBe(422);
    expect(named.body.error.message).toContain('"pilot two" is not a username');
    // Nothing refused was stored.
    expect(
      await settingsService.resolve<string[]>(SettingKeys.OfflinePilotAccounts, {
        userId: null,
        branchId: null,
      }),
    ).toEqual([]);
  });

  it('inactivity (the server’s rule) closes the session and keeps the grant', async () => {
    const phone = await enrolPhone(await makeAccount());
    await SessionModel.updateOne(
      { _id: new Types.ObjectId(phone.sessionId) },
      { $set: { lastUsedAt: new Date(Date.now() - 2 * 24 * HOUR) } },
    ).exec();
    const idle = await refreshRaw(phone.cookie);
    expect(idle.status).toBe(401);
    expect(idle.body.error.code).toBe(ErrorCodes.AUTH_SESSION_IDLE);
    expect((await sessionRow(phone.sessionId))?.revokedReason).toBe('idle-timeout');
    await expectKept(phone.grant);
  });

  it('the stolen-cookie check (refresh-reuse) closes the session and keeps the grant', async () => {
    const phone = await enrolPhone(await makeAccount());
    const rotated = await refreshRaw(phone.cookie);
    expect(rotated.status).toBe(200);
    // The old cookie again: a reply lost on a weak network reads exactly like this.
    const replay = await refreshRaw(phone.cookie);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe(ErrorCodes.AUTH_SESSION_REVOKED);
    expect((await sessionRow(phone.sessionId))?.revokedReason).toBe('refresh-reuse');
    await expectKept(phone.grant);
  });
});

// ── Rate limits ─────────────────────────────────────────────────────────────

describe('the limits on the grant routes', () => {
  it('issue: 10 per access token per 5 minutes', async () => {
    const account = await makeAccount();
    const signed = await signIn(account);
    // Counted before validation, like the passkey registration steps.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const res = await request(app)
        .post('/api/v1/auth/offline/grants')
        .set(bearer(signed.token))
        .send({});
      expect(res.status).toBe(400);
    }
    const limited = await request(app)
      .post('/api/v1/auth/offline/grants')
      .set(bearer(signed.token))
      .send({});
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe(ErrorCodes.RATE_LIMITED);
    // Another session of the same person has its own bucket: per token, not per account.
    const other = await signIn(account);
    expect(
      (await request(app).post('/api/v1/auth/offline/grants').set(bearer(other.token)).send({}))
        .status,
    ).toBe(400);
  });

  it('renew: 20 per access token per 5 minutes', async () => {
    const phone = await enrolPhone(await makeAccount());
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect((await renewRaw(phone.token, phone.grant)).status).toBe(200);
    }
    const limited = await renewRaw(phone.token, phone.grant);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe(ErrorCodes.RATE_LIMITED);
  });

  it('check: 30 per grant per 5 minutes, each grant its own bucket', async () => {
    const phone = await enrolPhone(await makeAccount());
    const other = await enrolPhone(await makeAccount());
    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect(
        (await checkRaw({ grantId: phone.grant.grantId, checkSecret: phone.grant.checkSecret }))
          .status,
      ).toBe(200);
    }
    const limited = await checkRaw({
      grantId: phone.grant.grantId,
      checkSecret: phone.grant.checkSecret,
    });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect((await check(other.grant)).action).toBe('keep');
    // Another spelling of the same id is the same grant, and the same bucket.
    const upper = await checkRaw({
      grantId: phone.grant.grantId.toUpperCase(),
      checkSecret: phone.grant.checkSecret,
    });
    expect(upper.status).toBe(429);
  });

  it('check: a caller who knows only the grant id cannot spend the phone’s bucket', async () => {
    const phone = await enrolPhone(await makeAccount());
    // The id is in the audit trail; the secret is not. A junk secret answers as an unknown grant,
    // and fills a bucket of its own.
    const junk = { grantId: phone.grant.grantId, checkSecret: 'A'.repeat(43) };
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const res = await checkRaw(junk);
      expect(res.status).toBe(200);
      expect((res.body.data as OfflineGrantStatusDto).action).toBe('wipe');
    }
    expect((await checkRaw(junk)).status).toBe(429);
    // The phone itself still hears keep, and its own grant is untouched.
    expect((await check(phone.grant)).action).toBe('keep');
  });

  it('check: under the renewal ceiling per address, not the sign-in one — a whole office reconnects at once', async () => {
    // One office behind one address. Refused by validation, so cheap, but counted by the ceiling.
    const office = '203.0.113.90';
    const from = () =>
      request(app).post('/api/v1/auth/offline/check').set('X-Real-IP', office).send({});
    expect(env.AUTH_REFRESH_RATE_LIMIT_PER_IP).toBeGreaterThan(env.AUTH_RATE_LIMIT_PER_IP);
    for (let attempt = 0; attempt < env.AUTH_REFRESH_RATE_LIMIT_PER_IP; attempt += 1) {
      const res = await from();
      if (res.status !== 400) throw new Error(`refused at ${String(attempt + 1)}: ${res.status}`);
    }
    const limited = await from();
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe(ErrorCodes.RATE_LIMITED);
  });
});
